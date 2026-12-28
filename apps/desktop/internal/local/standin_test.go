package local

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
	"time"
)

// D1211: what stands in for a moved Ducter is neither the Ducter of this Mac nor an old build of it.
func TestStandInIsNoDucter(t *testing.T) {
	body := `{"ok":true,"away":"gone","pid":1,"version":"0.1.0"}`
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(body)) }))
	defer s.Close()
	u, _ := url.Parse(s.URL)
	port, _ := strconv.Atoi(u.Port())
	if _, ok := HealthBuild(port, time.Second); ok || Healthy(port, time.Second) || !StandIn(port, time.Second) {
		t.Error("a stand-in reads as a Ducter: the app would restart it")
	}
	body = `{"ok":true,"build":"abc","headSeq":3}`
	if b, ok := HealthBuild(port, time.Second); !ok || b != "abc" || !Healthy(port, time.Second) || StandIn(port, time.Second) {
		t.Error("a Ducter reads as a stand-in")
	}
}
