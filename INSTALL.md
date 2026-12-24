# Install El Mokh on your own server

You copy a few commands and answer two questions. Plan about 30 minutes, most of it waiting.

## What you need

1. **A server (VPS)** with **Ubuntu 24.04** (tested) or 22.04. Debian works too if you install Docker first.
   - 2 GB of memory. Building the app needs about 1 GB free; after that it runs on about 250 MB.
   - 10 GB of free disk.
   - The password or key to log in to it.
   - It may already have websites on it. El Mokh stays out of their way: see [Servers that already have websites](#servers-that-already-have-websites).
2. **A domain** you own, for example `example.com`. El Mokh gets its own name under it, such as `mokh.example.com`. It can't work without one: phones only allow notifications on a secure (HTTPS) address.
3. **Your own AI**, one of these two:
   - **An Anthropic API key.** You pay Anthropic for what you use. This is the simple way.
   - **Your own [claude-sidecar](https://github.com/NebrasAbderrazak/claude-sidecar)**, if you already pay for a Claude plan and want to use it here. It is only for your own personal use, never for other people.

What works with which:

| | Anthropic API key | claude-sidecar |
|---|---|---|
| Saving, reminders, questions about your data | yes | yes |
| Talking to Mokh by voice | yes | yes |
| The weekly report, Sunday at 20:00 | yes | yes |
| Reading a photo: a receipt, a contract, a letter, a label | yes | not yet |
| Asking about a plan ("Can I go away from 12 to 15 February?") | yes | yes |
| ...and looking up an outside rule for it | yes, if search is on | not yet |
| Searching the internet from the chat | yes, if you turn it on (costs extra) | not yet |
| Mokh building a new feature for you | no | no |

- **Voice** needs no extra key: your phone or browser listens and speaks. If yours can't listen (Firefox, for example), add a Groq key in Settings, under **Listening**. For answers in Tunisian Darija with a Tunisian voice, add a Microsoft Azure Speech key under **Tunisian voice**.
- **Internet search** is off until you say yes. Anthropic charges **$10 per 1,000 searches** ([their price page](https://platform.claude.com/docs/en/about-claude/pricing)), so 1 cent each, plus the normal price of the text Mokh reads from the pages. One question takes 1 to 6 searches. A search that fails is not charged. Mokh shows the pages he used under his answer.
- **Photos** are read once and not kept. He reads what is printed, he isn't a lawyer or a doctor: check anything important on the paper itself.
- **Plans**: Mokh checks what you told him, such as dates and reminders. With search off, he can't look up rules, so he should tell you what to check yourself.
- **How far this was tested**: photos, plans and search were tried with a real AI through the author's own claude-sidecar. The Anthropic key path was only tested against a stand-in for Anthropic, not yet with a real key.
- **Building new features** is not part of this version. If you have seen Mokh do it in a video, that was the author's own server, which has a separate, locked-down builder.

## 1. Point your domain at the server

Where you bought the domain (or in Cloudflare), open the DNS settings and add a record:

- Type: `A`
- Name: `mokh`
- Value: your server's IP address, for example `203.0.113.10`
- If it's Cloudflare: click the orange cloud so it turns **grey** ("DNS only")

Wait 5 minutes.

## 2. Log in to the server

On your computer, open a terminal (Windows: PowerShell) and type, with your own IP address:

```
ssh root@203.0.113.10
```

If your hosting company gave you another name than `root`, use that. The commands below work for both.

**Only if your server has 1 GB of memory, or already runs other things**, add 2 GB of swap (disk used as extra memory). Skip it if `swapon --show` lists some already:

```
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 3. Install

```
sudo apt update
sudo apt install -y git
sudo git clone https://github.com/NebrasAbderrazak/mokh.git /opt/elmokh
cd /opt/elmokh
sudo ./elmokh install
```

It asks two things:

1. Your domain. Type it without `https://`, for example `mokh.example.com`.
2. Whether Mokh may search the internet. Type `y` for yes, or press Enter for no. Anthropic charges extra for searches: see the table above.

Then it does everything itself:

- installs Docker if it isn't there (Docker keeps El Mokh in its own box, apart from the rest of the server)
- creates your secret keys, in the file `/opt/elmokh/.env`. They never leave your server.
- builds the app (3 to 10 minutes)
- starts the database, the app with its reminders, and the HTTPS certificate
- sets a backup for every night at 03:30

At the end it shows two things. Keep them on screen:

```
https://mokh.example.com/app
Setup code: xxxx-xxxx-xxxx
```

If it says there is already a web server, go to [Servers that already have websites](#servers-that-already-have-websites), then come back.

By using the certificate you accept the terms of [Let's Encrypt](https://letsencrypt.org/repository/), who give it for free.

## 4. Create your account

1. Open `https://mokh.example.com/app` (your own domain).
2. Type the **setup code**, a name, and a password of at least 10 characters. The code is there so that nobody else can take your app before you.
3. Tap **Create my brain**, then answer the short questions: your language, country and currency.

The first account owns this copy. Nobody else can sign up after you.

To sign in later, on your phone for example, use the name you gave in the short questions ("What should Mokh call you?") and your password.

## 5. Connect your AI

After the questions, Mokh says that no AI is connected yet. Tap **Connect one in Settings** and scroll to **Your AI**. (Later, Settings is the gear at the top of Home.)

**With an Anthropic API key**

1. Go to [platform.claude.com](https://platform.claude.com), create an account and add a little credit (Billing).
2. While you're there, set a monthly spending limit, so there are no surprises.
3. Under **API keys**, create a key and copy it.
4. In El Mokh, tap **Anthropic API key**, paste it, and tap **Save and test**. It should say **Connected**.

The model is `claude-opus-5-5`. For a lower bill, write `claude-sonnet-5-5` instead.

**With your own claude-sidecar**

1. Install it on the same server, with [its own guide](https://github.com/NebrasAbderrazak/claude-sidecar). It shows you a key that starts with `csk_`.
2. In El Mokh, tap **My sidecar**. URL: `http://127.0.0.1:8787`. Paste the key, and tap **Save and test**.

Now go to Home and write one line, for example `coffee 2.5`. Mokh files it.

## 6. Put it on your phone

**iPhone** (iOS 16.4 or newer): open your address in **Safari**, tap **Share**, then **Add to Home Screen**. Open El Mokh from the new icon, not from Safari.

**Android**: open your address in **Chrome**, tap the menu **⋮**, then **Add to Home screen** or **Install app**.

Then, in the app on the phone:

1. Open **Reminders** and turn on **Notifications on this device**.
2. On Home, write `remind me in 2 minutes to drink water`.
3. Lock the phone and wait. The notification comes.

## Every day after that

Always go to the folder first:

```
cd /opt/elmokh
```

| You want to | Command |
|---|---|
| See if it's running | `sudo ./elmokh status` |
| Get the newest version | `sudo ./elmokh update` |
| Save everything in one file, now | `sudo ./elmokh backup` |
| Put a backup back | `sudo ./elmokh restore backups/NAME.tar.gz` |
| Let Mokh search the internet, or stop it | `sudo ./elmokh search on` or `sudo ./elmokh search off` |
| Set a new password | `sudo ./elmokh password` |
| Restart it | `sudo ./elmokh restart` |
| See what went wrong | `sudo ./elmokh logs` |

It starts by itself when the server restarts.

**Updating** makes a backup first. If the new version doesn't start, the old one comes back by itself.

**Backups** are made every night in `/opt/elmokh/backups` and kept for 14 days. If the server dies, they die with it, so copy one to your computer now and then. On **your computer**:

```
scp root@203.0.113.10:/opt/elmokh/backups/NAME.tar.gz .
```

(`ls /opt/elmokh/backups` on the server shows the names.) A backup also holds the key that reads it. **Whoever has the file can read everything in it**, so keep it somewhere private.

**Moving to a new server:** install El Mokh there with this guide, copy a backup to its `/opt/elmokh/backups` folder, and run the restore command.

## Servers that already have websites

El Mokh's installer never changes a web server that is already there. It builds its own box, starts the app on a private address inside the server (`127.0.0.1:3210`, or the next free number), and stops there. You add the last piece.

**nginx**

```
sudo ./elmokh nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d mokh.example.com
```

The first command adds one new file, `elmokh.conf`, checks it, and takes it out again if nginx refuses it. Your other sites' files aren't touched. The last command gets the certificate, and asks for your email and your OK on their terms.

**Caddy**: add this to your Caddyfile and reload Caddy:

```
mokh.example.com {
    redir / /app
    reverse_proxy 127.0.0.1:3210
}
```

**Something else** (Apache, Plesk, cPanel, Traefik...): make a site for your domain with HTTPS that passes everything to `http://127.0.0.1:3210`. It must pass on the original `Host` and set `X-Forwarded-For`, let 8 MB uploads through, and not hold answers back (no buffering).

Good to know on a shared server:

- The number may not be 3210. `grep PORT /opt/elmokh/.env` shows yours.
- If Docker isn't there yet, the installer adds it from Ubuntu's own packages. Docker adds its own firewall rules. Websites don't notice, but if this server also runs virtual machines or works as a VPN or router, read about [Docker and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/) first.
- The app may use at most 1 GB of memory. While it is being built, the server is busy for a few minutes.

## Remove it

```
cd /opt/elmokh
sudo ./elmokh uninstall
```

This stops and removes El Mokh, but keeps your data. `sudo ./elmokh install` brings it back.

To delete your data too, which can't be undone:

```
sudo ./elmokh uninstall --delete-data
```

It asks you to type `DELETE`. Then you can delete the folder, and **your backups with it**:

```
cd ~
sudo rm -rf /opt/elmokh
```

Docker stays, in case something else uses it.

## When something fails

You can always run `sudo ./elmokh install` again. It continues, and never replaces your keys or your data.

| What you see | What to do |
|---|---|
| `Not enough free memory to build the app` | Add swap: step 2. |
| `... doesn't point anywhere yet` | The domain isn't ready. Check step 1, wait 10 minutes, try again. |
| `The build failed` | Run the same command again. If it stops at the same place, the server is out of memory: add swap (step 2). |
| `there is no HTTPS certificate yet` | 1. The domain must point to this server. 2. In your hosting company's website, look for a **firewall** and open ports **80** and **443**. 3. Cloudflare's cloud must be grey. It then works by itself within a few minutes. To see why not: `sudo ./elmokh logs https` |
| The page doesn't open | `sudo ./elmokh status`, then `sudo ./elmokh logs`. |
| Signing in brings you back to the sign-in page | The address must start with `https://`. |
| `That setup code isn't right` | See it again with `sudo grep SETUP_CODE /opt/elmokh/.env` |
| `This El Mokh already has an owner` and it isn't you | Somebody had your code. Nothing is saved yet, so start over: `sudo ./elmokh uninstall --delete-data`, then `sudo ./elmokh install`. |
| `Anthropic refused the API key` | Copy the key again, all of it, and check that the account has credit. |
| Mokh says internet search is off | Turn it on: `sudo ./elmokh search on`. Already on? In the [Claude Console](https://platform.claude.com/settings/capabilities), check that web search is allowed. With a claude-sidecar it doesn't work yet. |
| Mokh says the internet search didn't work | Try again in a few minutes. If it goes on, `sudo ./elmokh logs` says why. |
| `Can't reach the sidecar` | It must run on this same server. Check with `curl http://127.0.0.1:8787/health` |
| No notification on iPhone | Open El Mokh from its Home Screen icon, and turn notifications on **there**. Then look at iPhone Settings › Notifications. |
| The disk fills up after many updates | `docker builder prune` clears what old builds left behind. It asks first. |
| Forgot your name or password | `sudo ./elmokh password` shows the name and sets a new password |
| `There is El Mokh data on this server, but its keys (.env) are gone` | Put back the old `.env`. Without it, or a backup, the saved data can't be read by anyone. |

Still stuck? Open an issue and paste the end of `sudo ./elmokh logs`. Read it first and take out anything private. **Never paste your `.env` file or a backup.**
