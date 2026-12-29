---
title: Passwords & cards
description: Save a sign-in, a card or your travel details once, and let your partner book and buy for you, with your Go on every payment.
order: 5.5
---

# Passwords & cards

Ask your partner to book a hotel, a flight or buy something, and it can fill in the forms for
you: your sign-in, your card, your name and passport number. It fills them into its own browser
without the AI ever seeing them, and it asks you before every payment.

Open **Settings › Passwords & cards** (in Chinese, **设置 › 密码和银行卡**) on your Mac, phone, iPad
or Android phone. It holds what Ducter uses to sign in, pay and fill in addresses for you, kept
locked on your computer.

## What you can save

- **Sign-ins:** a website, your user name or email, and the password. A sign-in is only ever
  filled on its own website. The first time it's used there, your partner asks you once.
- **Cards:** the number, expiry and the name on the card. Type the expiry as it's printed
  (08/29), or just the digits (0829, or 829 for August): the slash goes in as you type. The
  security code (the 3 or 4 digits on the back) is never saved: you type it each time you pay.
- **Call it** (optional, on a sign-in or a card): what the list calls it, like **United
  MileagePlus** or **Work card**. Leave it empty and it goes by its website, or by the card's
  network and last four digits (Visa ••4242). A name is up to 40 characters; a long one shows on one line
  in the list, cut short, and in full when you open it.
- **Proxy passwords:** a password for a proxy that one of your computers' browsers goes out
  through (see [Exit](devices.md#going-out-through-your-own-address)). The address carries the
  user name; the password is kept here and handed only to that computer when its browser starts.
- **Your details:** your name as on your ID, email, phone, seat and meal preferences, your
  passport, birthday, home address, known traveler number and loyalty numbers.
  - Your name, email, phone, seat and meal your partner can read, so it can choose a window seat
    or say whose name the booking is in.
  - Your passport, birthday, address and loyalty numbers it can't read. It only fills them in, and
    the first time it gives one to a website it asks you.

## Using sign-ins from 1Password

If your sign-ins already live in 1Password, they can stay there. Ducter keeps only which site and
user name each one is for, and gets the password from 1Password at the moment it fills it in.

It has been tried with a real 1Password account on Linux: connecting, filling a password and a one-time code, and saying
so when a sign-in was gone or the token was revoked. Nobody has told us yet how it goes on a Mac, or on a page with a separate
box for each digit of the code. If you try either, [tell us](https://github.com/wey-gu/ducter/issues/895).

It takes about five minutes:

1. **Install `op`,** 1Password's own command-line tool, on the computer Ducter runs on. In Ducter, open **Settings ›
   Passwords & cards**, find **Use from 1Password** and choose **Connect 1Password**. If `op` isn't there, the page
   shows the one line that installs it, for you to run on that computer; Ducter doesn't install it. Then tap **It's installed, check again**.
2. **Make a small vault.** In 1Password, make a new vault, for example **Ducter**, and put in it only the sign-ins tasks need.
   Each one needs its website filled in.
3. **Make a service account.** On 1Password.com go to **Developer › Directory**, choose **Other** under **Infrastructure Secrets Management**, then
   **Create a Service Account**. Give it a name, say no to creating vaults, choose only the **Ducter** vault, and with the settings icon
   next to it leave only permission to read, which can't be changed later. Then choose **Create Account**. You can't choose your personal vault. In a Teams or Business account, an owner or admin may have to do this.
4. **Copy the token** 1Password shows. It's shown only once, so choose **Save in 1Password** too, in another vault than this one.
5. **Paste it in Ducter** and tap **Connect**. Ducter asks 1Password for the list before it keeps the token, and shows how many sign-ins it can use.

**Check it** asks again at any time and says in words what worked, or which step it stopped at. **See the result** shows the same
as text you can paste in public: versions, counts and the kind of error, never the token, a password, a name or a website.

The sign-ins then appear in your list marked **In 1Password**. They work like the others: each only on
its own website, asked about the first time, and listed under **Where it was used**. If the sign-in has a
one-time code in 1Password, that can be filled in too. To change or delete one, do it in 1Password.

What to know:

- At the moment it is filled in, the password passes through Ducter on that computer. It isn't kept, and Ducter never shows it to the AI.
- The token is kept locked like a card number. But a task that can run commands on the computer Ducter runs on, such as one writing code there,
  could get at whatever the token can read. That is why the vault should be small.
- If you think a task got at it, revoke the token: on 1Password.com choose **Developer**, open the service account under **Service accounts**, and choose
  **Revoke Token**. It stops working at once. Then change the passwords that were in that vault.
- Ducter runs only the `op` it found when you connected. If that one moves, it shows you where the new one is and waits for you to say **Use this one**. One that another account on
  that computer can change is never used; the page says so, and where it is.
- Your OK for a website is for that one sign-in. Move it to another vault and back, and you're asked again.

When a password can't be fetched, the task's sign-in card says why: the token was revoked, the sign-in was
moved, 1Password can't be reached, its limit on requests was reached. You can sign in yourself as usual, or tap **Try 1Password again**
once it's sorted out.

**Remove** deletes the token here and takes those sign-ins off the list. Nothing changes in 1Password; revoke
the service account there if you're done with it.

## Paying

When a task gets to a checkout, you get a card:

> **Pay on ryokan-kurashiki.jp?**
>
> - **Amount:** JPY 38,400
> - **For:** 1 night, Nov 20
> - **Merchant:** ryokan-kurashiki.jp (first payment here)
> - **Card:** Visa ••4242

Type your card's security code and tap **Pay**, or tap **Not now** and nothing is paid. The
shop's name comes from the page itself, not from the AI. After you tap Pay, the card is filled
only on that site, for that one task, within 15 minutes. If the total changes, you're asked again.

Many shops take cards through a payment company's form shown on their page. The card then has one more
line, **Entered on**, with that company's site. If the form turns out to be from any other site, nothing
is filled and you're asked again.

If nothing is saved, the task stops at the checkout or sign-in page and you finish it yourself.

## In an app on your phone

When a task [uses your Android phone](phone.md), or Ducter's own one, it can fill in the same things in an app there.

- **The first time in each app**, you get a card that names the app, its id and the phone. For a
  sign-in, the card also says whether the website lists that app as its own. After your **OK** it
  doesn't ask again in that app.
- **Every payment** has its own Pay card, with the app where the merchant would be. Your **Pay**
  also covers that app's pay button, for 15 minutes.
- **A web page inside an app** hides its address, so the card says so, and your OK is only for that task.
- **Not in a browser on the phone:** Ducter can't be sure which site it shows. A task uses the site's
  app, Ducter's own browser, or asks you to do that step.
- While something filled in shows on the screen, the task gets no pictures of it, and no recording runs.

On your own phone this needs the latest Ducter app; an older one tells the task to ask you to update it.

## What nobody sees

- After you save a password or card number, it is never shown again: not to the AI, not in your
  conversation, not in Settings, and not to you. Settings shows the site and user name, or the
  card's last four. To change one, type the new one; to look one up, use your own password manager.
  Adding a sign-in again for a site and user name already saved changes that one, so you never end
  up with two.
- If you paste a card number or password into the conversation, it's hidden on screen and never
  passed to a task. It has still reached the AI, so it's best to add it in Passwords & cards instead.
- One-time codes (unless the sign-in keeps its code [in 1Password](#using-sign-ins-from-1password)), bank checks (3-D Secure) and passkeys are yours: a task opens that page and you
  finish it yourself, in a live view of Ducter's browser, while the AI can't see.

## Keys a task asks you for

Some work needs a key: a deploy key, an API key, an access key for your code host. When a task needs one,
you get a card in the conversation:

> **Deploy the blog needs a key**
>
> - **What:** DigitalOcean deploy key
> - **Variable:** DO_TOKEN
> - **Why:** to push the new build

Paste the key and tap **Save and continue**. Choose **Remember it** (the default) and the next
task that needs the same key gets it without asking; choose **Just this once** and it's given to
this task only and forgotten when the task ends. **Don't give** tells the task to carry on without
it and say what's left undone.

The card waits for you. If you answer after the task has paused, or after Ducter restarted, the
task picks up again by itself.

What you can count on: the key never shows in your conversation or in the task's history, and
the AI that you talk to never sees it. The task uses it only inside the command that needs it.
What a task could still do: if it printed the key on purpose, it would see it itself. Every time
a key is given or refused is listed under **Where it was used**.

In **Settings › Passwords & cards › Keys** you can add a key yourself, see which are kept (by name, never
the key), remove one, or turn off **Let tasks ask you for keys**. When it's off, a task only says
in its report which key it needs.

For now this works for tasks on the computer Ducter runs on; a task on another of your computers
says in its report which key it needs (coming soon).

## Signing in with a code

Some sign-ins happen on a web page: a task runs a sign-in on one of your computers, and it shows a
page and a one-time code for you to enter there (GitHub's, for example). You get a card:

> **Sign in to GitHub**
>
> Open GitHub's page and enter this code. I'll see when you're signed in, so no need to tell me.
>
> **8694-B656**  **Copy**

Tap **Open GitHub**: it copies the code and opens the page in your browser (Safari on an iPhone), so
you only paste it there and confirm. **Copy** copies the code by itself. You don't reply: once
you've confirmed it, the card says **Signed in to GitHub** and the task carries on.

A code works for about 15 minutes, and the card says how long it still has. If it runs out,
tap **Get a new code** and the task starts the sign-in again with a fresh one. **Not now** leaves
the task waiting.

Links and codes in any question a task asks are real too: a link opens in your browser, and a
code in it copies with one tap.

## Where it's kept

Everything is kept on the computer Ducter runs on, locked. On a Mac the key is in that Mac's
keychain; on a Linux server it's in a file other accounts can't read. Tasks that run commands on that computer use the same
account as Ducter, so such a task could get at the key, and with it at what is saved here. It's never copied to your phone
or other computers. The top of the Passwords & cards page says where; tap **How it works** for where its key is.

## Where it was used

**Where it was used** lists every fill, every payment you said Go to, every OK and every time you
said no, with the site, the task and when. **Remove** deletes a saved thing at once.

## Not here yet

- Using Bitwarden, or your personal 1Password vault, directly: coming soon. On a Mac, tasks that use
  your own Chrome already have your password manager there.
- Face ID or Touch ID on the Pay card: coming soon.
- Reading a code from your email for you: coming soon.
