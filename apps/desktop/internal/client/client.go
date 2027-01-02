// Package client is the WebSocket client to Ducter's main process
// (ws://127.0.0.1:${DUCTER_PORT:-7777}/ws). It says hello with the cursor
// of the last event seen, streams server frames to a callback, and
// reconnects with backoff, resuming from the cursor.
package client

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/rand/v2"
	"net"
	"net/url"
	"os"
	"sync"
	"time"

	"golang.org/x/net/websocket"

	"github.com/wey-gu/ducter/apps/desktop/internal/protocol"
)

// Status is the connection's state, for the UI.
type Status int

const (
	Connecting Status = iota
	Connected
	Disconnected
)

// DefaultURL is the main process's WebSocket, from DUCTER_URL or
// DUCTER_PORT (7777).
func DefaultURL() string {
	if u := os.Getenv("DUCTER_URL"); u != "" {
		return u
	}
	port := os.Getenv("DUCTER_PORT")
	if port == "" {
		port = "7777"
	}
	return "ws://127.0.0.1:" + port + "/ws"
}

// Options configure a client.
type Options struct {
	URL string
	// Token is a device token from pairing (internal/remote); sent as
	// Authorization: Bearer. Loopback servers need none.
	Token   string
	Persona string
	// PersonaOf (D309), when set, is the partner to show, read at each
	// hello (a switch, then a reconnect, keeps it); it wins over Persona.
	PersonaOf func() string
	Locale    string // zh | en
	// Version is this app's version, said in the hello ("" a dev build).
	Version string
	// Cursor returns the seq of the last event the app holds, sent with
	// each hello so a reconnect resumes there; 0 asks for the start.
	Cursor func() int64
	// OnFrame gets every server frame, on the client's goroutine.
	OnFrame func(protocol.ServerFrame)
	// OnRaw gets the same frame with its JSON, before OnFrame (D1172).
	OnRaw func([]byte, protocol.ServerFrame)
	// OnStatus gets the connection's state as it changes.
	OnStatus func(Status, error)
	// Gone (D520) asks the home, after it refused the socket off this
	// machine, whether this device's credential is gone there: gone only on
	// the home's own signed word (remote.AskStanding), with its reason
	// ("revoked", "unknown"). A refused upgrade alone is a proxy's 502 as
	// often as anything, so without it the pairing stays and the client
	// keeps trying. Nil: never gone.
	Gone func(ctx context.Context, url, token string) (reason string, gone bool)
	// Jitter spreads each wait between tries (nil: ±20% at random), so
	// every device of a home that restarts doesn't dial on the same beat.
	Jitter func(time.Duration) time.Duration
	// OffMachine applies the rules for a home on another computer whatever
	// the address (tests' fake homes listen on loopback).
	OffMachine bool
	// DialTimeout overrides the package's DialTimeout for this client (tests).
	DialTimeout time.Duration
}

// Waits between tries (D520): 250 ms doubling to RetryCap; after an outage
// of LongAfter, to LongCap. A home that said this device is gone is asked
// again only every GoneWait (a pairing or a kick asks at once).
var (
	RetryCap = 5 * time.Second
	// D1057: a home's restart or update is a minute or two; only an outage
	// longer than that slows the tries (it was one minute, so an update on
	// hel left the app waiting 15 s between tries just as the home came back).
	LongAfter = 5 * time.Minute
	LongCap   = 15 * time.Second
	// DialTimeout bounds one dial (D1057): a dial that hangs (a VPN that drops
	// packets, a proxy that never answers) is given up and tried again,
	// never waited on with no end while the app says it is connecting.
	DialTimeout = 20 * time.Second
	// BackSoonFor is how long a home that said it is restarting is dialled
	// every second (D1057); then the usual waits.
	BackSoonFor = 3 * time.Minute
	GoneWait    = time.Minute
)

// Client is a connection that keeps itself up.
type Client struct {
	opt Options

	mu   sync.Mutex
	conn *websocket.Conn
	// kick cuts a reconnect's wait short.
	kick chan struct{}
	// backSoon: until then the home said it is restarting (D1057): tries every second.
	backSoon time.Time
	// next is when the next attempt starts, while waiting.
	next time.Time
	// url and token are what the next attempt dials (Retarget changes them).
	url, token string
	// asleep: the Mac is going to sleep (D293); no dialling until Wake.
	asleep bool
	// down is when the connection was last lost (zero while connected, and
	// before the first connection).
	down time.Time
	// D1068 (D543 on the Mac): heard is when the open socket last said
	// anything; probing, a probe is out; pings, the home answers pings;
	// pinged and ponged, the pings sent and pongs heard on this socket (they
	// come in order); proof, the pong that ends the probe (D1129);
	// pingAt, the last ping sent; slowest, the slowest pong lately; probeN
	// numbers the probes, so an old one's timer never ends a newer one.
	heard   time.Time
	probing bool
	probeN  int
	pings   bool
	pinged  int
	ponged  int
	proof   int
	pingAt  time.Time
	slowest time.Duration
	// D1098: waits are the tasks' newest windows asked on this socket; up, when it connected.
	waits map[string]*windowWait
	up    time.Time
}

// windowWait is what came in while a task's newest window was waited on (D1098), so a slow
// open says whether the link fell silent or other frames went first.
type windowWait struct {
	at, last time.Time
	silent   time.Duration
	bytes    int
}

// slowWindow is how long a newest window may take before the log says why.
const slowWindow = 3 * time.Second

// tookLocked counts a frame of n bytes against every window waited on.
func (c *Client) tookLocked(n int, now time.Time) {
	for _, w := range c.waits {
		w.silent = max(w.silent, now.Sub(w.last))
		w.last, w.bytes = now, w.bytes+n
	}
}

// windowCame ends a task's wait; slow, it returns the line that says what the time went on.
func (c *Client) windowCame(task string, n int, now time.Time) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	w := c.waits[task]
	if w == nil {
		return ""
	}
	delete(c.waits, task)
	took := now.Sub(w.at)
	if took < slowWindow {
		return ""
	}
	ms := func(d time.Duration) time.Duration { return d.Round(10 * time.Millisecond) }
	return fmt.Sprintf("task %s: %v on the socket (up %v when asked): %d KB came before its own %d KB; longest silence %v; slowest answer lately %v",
		task, ms(took), ms(w.at.Sub(c.up)), (w.bytes-n)/1024, n/1024, ms(w.silent), ms(c.slowest))
}

// Liveness (D293): with a home that answers pings, one every PingEvery, and
// a socket silent for DeadAfter is closed and dialled again (a Mac that
// changed Wi-Fi keeps a dead socket open otherwise).
var (
	PingEvery = 15 * time.Second
	DeadAfter = 45 * time.Second
	// D1068 (D543 on the Mac): when the person asks for something (opens a
	// task, a file, sends, decides), the open socket gets a ping and
	// ProbeWait to say anything; silent, it is let go at once and dialled
	// again, and the app asks again on the new one. A dial gets WelcomeWait
	// for its welcome. Both are at least twice the slowest pong lately (a
	// slow home is kept, D951), capped at DeadAfter.
	ProbeWait   = 4 * time.Second
	WelcomeWait = 8 * time.Second
)

// asks are the frames the person waits on: each one makes the socket prove it is alive.
var asks = map[string]bool{
	"send": true, "task_send": true, "decide": true, "pile_hand": true,
	"task_history": true, "task_index": true, "file_open": true, "wb": true,
}

// patience is a wait at least twice the slowest answer lately, capped at DeadAfter.
func patience(base, slowest time.Duration) time.Duration {
	return min(max(base, 2*slowest), DeadAfter)
}

// Sleep tells the home this Mac is going to sleep and closes the socket, so
// its tasks say 睡着了 / Asleep at once instead of 连不上 / Can't reach later;
// nothing is dialled until Wake (D293).
func (c *Client) Sleep() {
	_ = c.Send(map[string]string{"t": "sleep"})
	c.mu.Lock()
	c.asleep = true
	conn := c.conn
	c.mu.Unlock()
	if conn != nil {
		conn.Close()
	}
}

// Wake dials again at once after the Mac woke (D293).
func (c *Client) Wake() {
	c.mu.Lock()
	c.asleep = false
	c.mu.Unlock()
	// A socket from before the sleep is dead whatever it says: start over.
	c.Redial()
}

// Redial drops the socket, live or not, and dials again at once: after a
// wake, or when the network came back (a socket from before is dead
// whatever it says; D520).
func (c *Client) Redial() {
	c.mu.Lock()
	conn := c.conn
	c.mu.Unlock()
	if conn != nil {
		conn.Close()
	}
	c.RetryNow()
}

// Nudge dials at once while there is no connection (the window came to the
// front, D520); a live connection is left alone.
func (c *Client) Nudge() {
	c.mu.Lock()
	up := c.conn != nil
	c.mu.Unlock()
	if !up {
		c.RetryNow()
	}
}

// DownSince is when the connection was lost, while it is; zero otherwise.
func (c *Client) DownSince() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.down
}

// New makes a client; Run connects it.
func New(opt Options) *Client {
	if opt.URL == "" {
		opt.URL = DefaultURL()
	}
	return &Client{opt: opt, kick: make(chan struct{}, 1), url: opt.URL, token: opt.Token}
}

// URL is the server the client dials.
func (c *Client) URL() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.url
}

// Retarget points the client at another server (after pairing) and
// reconnects there at once.
func (c *Client) Retarget(url, token string) {
	c.mu.Lock()
	c.url, c.token = url, token
	conn := c.conn
	c.mu.Unlock()
	if conn != nil {
		conn.Close()
	}
	c.RetryNow()
}

// ErrUnauthorized means the home itself said, signed with its key, that
// this device's credential is gone there (disconnected with `ducter
// devices`, or unknown to it), or that there never was one (a home off this
// machine dialled with no credential). Nothing else means it (D520).
var ErrUnauthorized = errors.New("ducter: this device isn't connected (pair it again)")

// GoneError is ErrUnauthorized with the home's reason: "revoked" (it
// disconnected this device), "unknown" (it has no such credential), or ""
// (there was no credential to offer).
type GoneError struct{ Reason string }

func (e *GoneError) Error() string        { return ErrUnauthorized.Error() }
func (e *GoneError) Is(target error) bool { return target == ErrUnauthorized }

// errKicked: a dial cut short by Retry (D1057), dialled again at once.
var errKicked = errors.New("ducter: dial cut short to try again now")

// ErrRefused means the socket was refused off this machine without the
// home saying this device is gone: a proxy in front of a home that is
// restarting (502), or a home that can't be asked. The pairing stays.
var ErrRefused = errors.New("ducter: the home's address refused the connection for now")

// RetryNow cuts the wait before the next reconnect short.
func (c *Client) RetryNow() {
	select {
	case c.kick <- struct{}{}:
	default:
	}
}

// Target is the server the client dials now and its device token ("" on
// this Mac's own home): the app's HTTP calls (pictures, D206) use them too.
func (c *Client) Target() (url, token string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.url, c.token
}

// NextAttempt is when the client will try again, while it waits; zero
// otherwise.
func (c *Client) NextAttempt() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.next
}

// Run connects and reconnects until ctx is done.
func (c *Client) Run(ctx context.Context) {
	const first = 250 * time.Millisecond
	backoff := first
	for ctx.Err() == nil {
		c.status(Connecting, nil)
		start := time.Now()
		err := c.session(ctx)
		if ctx.Err() != nil {
			return
		}
		if errors.Is(err, errKicked) {
			backoff = first // Retry pressed while a dial hung: a fresh dial now
			continue
		}
		if time.Since(start) > 10*time.Second {
			backoff = first // it was up a while: retry soon
		}
		now := time.Now()
		c.mu.Lock()
		if c.down.IsZero() {
			c.down = now
		}
		ceiling := RetryCap
		if now.Sub(c.down) > LongAfter {
			ceiling = LongCap // a long outage: still trying, a little less often
		}
		if now.Before(c.backSoon) {
			ceiling = time.Second // D1057: it said it is restarting: back any second
		}
		backoff = min(backoff, ceiling)
		wait := c.jitter(backoff)
		if errors.Is(err, ErrUnauthorized) {
			wait = GoneWait // the home said so: pairing again (a kick) brings it back
		}
		c.next = now.Add(wait)
		asleep := c.asleep
		c.mu.Unlock()
		c.status(Disconnected, err)
		timer := time.NewTimer(wait)
		tick := timer.C
		if asleep {
			tick = nil // asleep: only Wake (a kick) dials again
		}
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-tick:
		case <-c.kick:
			backoff = first
		}
		timer.Stop()
		c.mu.Lock()
		c.next = time.Time{}
		c.mu.Unlock()
		backoff *= 2
	}
}

func (c *Client) jitter(d time.Duration) time.Duration {
	if c.opt.Jitter != nil {
		return c.opt.Jitter(d)
	}
	return time.Duration(float64(d) * (0.8 + 0.4*rand.Float64()))
}

func (c *Client) status(s Status, err error) {
	if c.opt.OnStatus != nil {
		c.opt.OnStatus(s, err)
	}
}

func (c *Client) session(ctx context.Context) error {
	c.mu.Lock()
	target, token := c.url, c.token
	c.mu.Unlock()
	u, err := url.Parse(target)
	if err != nil {
		return err
	}
	// No trailing slash: core accepts only the bare loopback origin
	// (http://127.0.0.1:port), as browsers send it.
	origin := "http://" + u.Host
	if u.Scheme == "wss" {
		origin = "https://" + u.Host
	}
	cfg, err := websocket.NewConfig(target, origin)
	if err != nil {
		return err
	}
	cfg.Dialer = nil
	if token != "" {
		cfg.Header.Set("Authorization", "Bearer "+token)
	}
	// D1057: the dial has its own limit, and Retry cuts it short (before, a kick was read
	// only between tries, so pressing Retry during a hung dial did nothing).
	limit := DialTimeout
	if c.opt.DialTimeout > 0 {
		limit = c.opt.DialTimeout
	}
	dctx, cancel := context.WithTimeout(ctx, limit)
	done := make(chan struct{})
	var kicked bool
	var kmu sync.Mutex
	go func() {
		select {
		case <-c.kick:
			kmu.Lock()
			kicked = true
			kmu.Unlock()
			cancel()
		case <-done:
		}
	}()
	conn, err := cfg.DialContext(dctx)
	close(done)
	cancel() // the dial's context ends with the dial; the socket outlives it (x/net/websocket)
	kmu.Lock()
	wasKicked := kicked
	kmu.Unlock()
	if err != nil && wasKicked {
		return errKicked
	}
	if err != nil {
		// Off this machine, a refused upgrade may be Ducter's gate saying no,
		// or a proxy saying the home is away (502 while it restarts): only
		// the home's signed word sends this device back to pairing (D520).
		var de *websocket.DialError
		if errors.As(err, &de) && de.Err == websocket.ErrBadStatus && (c.opt.OffMachine || !isLoopback(u.Hostname())) {
			if token == "" {
				return &GoneError{} // no credential at all: nothing to keep
			}
			if c.opt.Gone != nil {
				if why, gone := c.opt.Gone(ctx, target, token); gone {
					return &GoneError{Reason: why}
				}
			}
			return ErrRefused
		}
		return err
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()

	persona := c.opt.Persona
	if c.opt.PersonaOf != nil {
		persona = c.opt.PersonaOf()
	}
	hello := protocol.Hello{T: "hello", Persona: persona, Locale: c.opt.Locale, Client: "desktop", Version: c.opt.Version, Gzip: true, Changes: true}
	if c.opt.Cursor != nil {
		if cur := c.opt.Cursor(); cur > 0 {
			hello.Cursor = &cur
		}
	}
	if err := websocket.JSON.Send(conn, hello); err != nil {
		return err
	}
	c.mu.Lock()
	c.conn = conn
	c.down = time.Time{}
	c.heard, c.probing, c.pings = time.Now(), false, false
	c.pinged, c.ponged, c.proof = 0, 0, 0
	// D1098: a ping the last socket never answered is not this one's: its age counted as the
	// home's slowest answer, and a silent socket was then waited on for up to DeadAfter.
	c.pingAt = time.Time{}
	c.waits, c.up = map[string]*windowWait{}, c.heard
	welcomeWait, deadAfter := patience(WelcomeWait, c.slowest), DeadAfter
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		c.conn = nil
		c.mu.Unlock()
	}()
	c.status(Connected, nil)

	// D293: pings once the home said it answers them (welcome.ping).
	pinging := false
	var board protocol.OnHandBase // D1095: On hand as this connection last heard it
	welcomed := false
	stopPing := make(chan struct{})
	defer close(stopPing)
	for {
		if pinging {
			_ = conn.SetReadDeadline(time.Now().Add(deadAfter))
		} else if !welcomed {
			// D1068: a dial whose welcome never comes (a proxy that took the upgrade and went
			// quiet) is let go, never waited on with no end.
			_ = conn.SetReadDeadline(time.Now().Add(welcomeWait))
		} else {
			_ = conn.SetReadDeadline(time.Time{})
		}
		var msg []byte
		if err := websocket.Message.Receive(conn, &msg); err != nil {
			return err
		}
		c.mu.Lock()
		if c.conn == conn {
			c.heard = time.Now()
			c.tookLocked(len(msg), c.heard)
			if len(msg) < 40 && bytes.Contains(msg, []byte(`"pong"`)) {
				c.ponged++
			}
			// D1129: only the pong of the newest ask's own ping ends its probe.
			// Anything else may have been on its way since before the link died:
			// it gives the pong behind it that much time again.
			if c.probing && c.ponged >= c.proof {
				c.probing = false
			} else if c.probing {
				c.listenLocked(conn)
			}
		}
		c.mu.Unlock()
		data, err := Unzip(msg)
		if err != nil {
			log.Printf("ducter: bad frame: %v", err)
			continue
		}
		if data, err = board.Whole(data); err != nil {
			log.Printf("ducter: bad frame: %v", err)
			continue
		}
		f, err := protocol.ServerFrame{T: protocol.OnHandSame}, error(nil)
		if !board.Same {
			f, err = protocol.DecodeServerFrame(data)
		}
		if err != nil {
			log.Printf("ducter: bad frame: %v", err)
			continue
		}
		if f.T == "pong" {
			c.mu.Lock()
			if !c.pingAt.IsZero() {
				// the slowest lately: a new slowest at once, a faster one eases it down
				rtt := time.Since(c.pingAt)
				c.slowest = max(rtt, c.slowest*3/4)
				c.pingAt = time.Time{}
			}
			c.mu.Unlock()
			continue
		}
		if f.T == "welcome" {
			welcomed = true
		}
		if f.T == "welcome" && f.Ping && !pinging {
			pinging = true
			c.mu.Lock()
			c.pings = true
			c.mu.Unlock()
			every := PingEvery
			go func() {
				t := time.NewTicker(every)
				defer t.Stop()
				for {
					select {
					case <-stopPing:
						return
					case <-t.C:
						c.mu.Lock()
						same := c.conn == conn
						c.mu.Unlock()
						if !same {
							return
						}
						_ = c.Send(map[string]string{"t": "ping"})
					}
				}
			}()
		}
		if f.T == "task_history" && f.AfterSeq == nil && f.BeforeSeq == 0 {
			if line := c.windowCame(f.TaskID, len(msg), time.Now()); line != "" {
				log.Printf("ducter: %s", line)
			}
		}
		if f.T == "going_away" {
			// D1057: the home stops on purpose; dial again every second while it comes back.
			c.mu.Lock()
			c.backSoon = time.Now().Add(BackSoonFor)
			c.mu.Unlock()
		}
		if c.opt.OnRaw != nil {
			c.opt.OnRaw(data, f)
		}
		if c.opt.OnFrame != nil {
			c.opt.OnFrame(f)
		}
	}
}

// Unzip is a frame's JSON: a large one comes gzipped (D284, hello.gzip),
// told by gzip's magic bytes (JSON never starts with them).
func Unzip(msg []byte) ([]byte, error) {
	if len(msg) < 2 || msg[0] != 0x1f || msg[1] != 0x8b {
		return msg, nil
	}
	zr, err := gzip.NewReader(bytes.NewReader(msg))
	if err != nil {
		return nil, err
	}
	defer zr.Close()
	return io.ReadAll(zr)
}

func isLoopback(h string) bool {
	if h == "localhost" {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

// ErrOffline is returned by Send while there is no connection.
var ErrOffline = errors.New("ducter: not connected")

// Send sends one client frame (any of protocol's client frame structs).
func (c *Client) Send(frame any) error {
	data, err := json.Marshal(frame)
	if err != nil {
		return err
	}
	var head struct {
		T         string `json:"t"`
		TaskID    string `json:"taskId"`
		BeforeSeq int64  `json:"beforeSeq"`
		AfterSeq  *int64 `json:"afterSeq"`
	}
	_ = json.Unmarshal(data, &head)
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.conn == nil {
		return ErrOffline
	}
	if head.T == "ping" {
		c.pingAt = time.Now()
		c.pinged++
	}
	if err := websocket.Message.Send(c.conn, string(data)); err != nil {
		return fmt.Errorf("ducter: send: %w", err)
	}
	if head.T == "task_history" && head.AfterSeq == nil && head.BeforeSeq == 0 && c.waits[head.TaskID] == nil {
		now := time.Now()
		c.waits[head.TaskID] = &windowWait{at: now, last: now}
	}
	if asks[head.T] {
		c.probeLocked()
	}
	return nil
}

// Probe asks the open socket to prove it is alive (D1068, D543 on the Mac):
// a ping (to a home that answers them) and ProbeWait of silence at most.
// Silent: the socket is closed at once and dialled again; the app asks again
// on the new one (Welcomed). The pong of the newest ask's ping ends it (D1129).
func (c *Client) Probe() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.probeLocked()
}

func (c *Client) probeLocked() {
	conn := c.conn
	// A home that answers no pings may be silent for a while with nothing wrong: only its steady limit.
	if conn == nil || !c.pings {
		return
	}
	if c.pingAt.IsZero() {
		c.pingAt = time.Now()
	}
	c.pinged++
	c.proof = c.pinged
	_ = websocket.Message.Send(conn, `{"t":"ping"}`)
	if !c.probing {
		c.probing = true
		c.listenLocked(conn)
	}
}

// listenLocked gives the socket ProbeWait to say something, from now.
func (c *Client) listenLocked(conn *websocket.Conn) {
	c.probeN++
	n := c.probeN
	wait := patience(ProbeWait, c.slowest)
	time.AfterFunc(wait, func() {
		c.mu.Lock()
		dead := c.conn == conn && c.probeN == n && c.probing
		if dead {
			c.probing = false
		}
		c.mu.Unlock()
		if dead {
			log.Printf("ducter: the socket said nothing in %v after an ask; dialling again", wait.Round(time.Millisecond))
			conn.Close()
		}
	})
}
