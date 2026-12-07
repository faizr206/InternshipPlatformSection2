# Hosting the demo from one Linux computer

This guide puts the platform on one Linux computer and gives it a public https link for the final demo and the
peer usability tests. Team P6/P7 wrote it. Everything here is free and needs no Cloudflare account.

## How it works

- `scripts/serve.sh` builds the frontend and starts **one** backend process. That process serves the pages
  and `/api/*` at the same address.
- With `--tunnel`, a Cloudflare quick tunnel gives that process a public link like
  `https://some-random-words.trycloudflare.com`. Anyone with the link can open the platform from a phone or
  laptop, on any network.
- The **OpenRouter key** for the assistant is the school's. It stays on this computer, in a file outside the
  repo. The backend reads it there. It never goes into git, a submission zip or the browser.
- Without the key, the app still works: the assistant then quotes approved answers only.

## 1. One-time setup

Do these steps on the Linux computer, in a terminal, as the normal user (not root).

1. Install the tools:
   - git and curl: `sudo apt install -y git curl` (Ubuntu/Debian).
   - uv (runs the Python backend): `curl -LsSf https://astral.sh/uv/install.sh | sh`. Then open a new terminal.
   - Node 22 (builds the frontend): use the installer for your system from https://nodejs.org (choose Node 22 LTS).
   - cloudflared (the tunnel): download the package for your computer from
     https://github.com/cloudflare/cloudflared/releases/latest and install it. On Ubuntu/Debian with an Intel/AMD
     processor, that is `cloudflared-linux-amd64.deb`: `sudo dpkg -i cloudflared-linux-amd64.deb`.
2. Get the code:
   ```bash
   git clone https://github.com/faizr206/InternshipPlatformSection2.git ~/InternshipPlatformSection2
   cd ~/InternshipPlatformSection2
   ```
3. Put the key in its file. Type or paste it **only** into this file: never into a chat, the repo or a screenshot.
   ```bash
   mkdir -p ~/.config/coop-platform && chmod 700 ~/.config/coop-platform
   nano ~/.config/coop-platform/secrets.env        # add one line: OPENROUTER_API_KEY=sk-or-...
   chmod 600 ~/.config/coop-platform/secrets.env
   ```
   The same file can also hold these optional settings, one per line:

   | Setting | Default | What it does |
   |---|---|---|
   | `OPENROUTER_MODEL` | `thinkingmachines/inkling-2-mini` | The model that rephrases approved answers |
   | `ASSISTANT_LLM_PER_MINUTE` | `8` | Model answers per visitor in any minute |
   | `ASSISTANT_LLM_DAILY_CAP` | `300` | Model answers per day for the whole site (resets at local midnight) |
   | `ASSISTANT_LLM` | `on` | `off` stops all model calls; the assistant then quotes approved answers only |

4. Set a credit limit on the key in the OpenRouter dashboard, with a daily or weekly reset. This is the hard stop
   if something goes wrong. The caps above are the first stop. When a cap is reached, the assistant shows the
   approved text instead.
5. Check that everything is ready:
   ```bash
   scripts/serve.sh --check
   ```
   Fix every line that says `FAIL`. A `note` is information only.

## 2. Start it

```bash
scripts/serve.sh --tunnel --reset
```

- The first start builds the frontend, which takes about a minute.
- When it is ready, it prints `Public link: https://….trycloudflare.com`. The link can take a minute to start
  working.
- `--reset` loads the fresh demo scenario. Use `--reset=midpoint` or `--reset=end` to load a later scenario.
  Without `--reset`, the data from last time stays.
- Test the link on a phone with Wi-Fi switched off before you share it.
- Press **Ctrl+C** to stop. The link stops working at once.

Other ways to run it:

| Command | Who can open it |
|---|---|
| `scripts/serve.sh` | This computer only: http://127.0.0.1:8000 |
| `scripts/serve.sh --lan` | Devices on the same network: `http://<this computer's address>:8000` |
| `scripts/serve.sh --tunnel` | Anyone with the printed link |
| `scripts/serve.sh --tunnel --skip-build` | Same, without rebuilding the frontend (faster restart) |

`PORT=8001 scripts/serve.sh …` uses another port.

## 3. Keep it running (optional)

For a long test session, install the systemd service. Then the platform restarts if it stops and starts again
after a reboot. You must build once by hand first, because the service starts with `--skip-build`.

```bash
scripts/serve.sh --check && (cd frontend && npm ci && npm run build)
mkdir -p ~/.config/systemd/user && cp deploy/coop-platform.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now coop-platform
sudo loginctl enable-linger "$USER"     # keeps it running after you log out
journalctl --user -u coop-platform -n 30 | grep "Public link"
```

- The service assumes the repo is at `~/InternshipPlatformSection2` and the time zone is `Asia/Dubai`. If not,
  edit `~/.config/systemd/user/coop-platform.service`.
- **The link changes every time the service restarts.** Look it up again with the `journalctl` command above.
- Stop it: `systemctl --user stop coop-platform`. Remove it: `systemctl --user disable --now coop-platform`.

Keep the computer awake and on power. On Ubuntu, stop it from sleeping with:
`sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`.
Undo this after the course with `unmask` and the same targets.

## 4. Update to the latest code

```bash
systemctl --user stop coop-platform      # only if you use the service
git pull
scripts/serve.sh --tunnel                # rebuilds; or, with the service: (cd frontend && npm ci && npm run build)
systemctl --user start coop-platform     # only if you use the service; then look up the new link
```

The demo data is in `~/.local/share/coop-platform/app.db`, outside the repo, so `git pull` never changes it.
To back it up, copy that file while the platform is stopped.

## 5. A fixed link instead (optional)

A quick-tunnel link is random. If you need the same link every time, use the static domain that comes with a
free ngrok account:
1. Start the platform with `scripts/serve.sh` (no `--tunnel`).
2. In a second terminal, run `ngrok http --url=https://<your ngrok domain> 8000`.

P04/P05's `legacy/p04-p05-coop/scripts/demo.sh` uses the same command. Before the first use, ngrok needs an
account and `ngrok config add-authtoken <token>`.

## Hosted link (Render, no computer to keep on)

The repo also builds into one Docker container (`Dockerfile`), so a free host can run it without anyone's computer.
On Render's free plan:

1. Sign in at https://render.com with GitHub.
2. **New → Web Service → Public Git Repository**, paste
   `https://github.com/faizr206/InternshipPlatformSection2`, click **Connect**, choose the branch, keep
   **Language: Docker** and **Instance type: Free**, then **Deploy Web Service**. (With admin rights on the repo,
   **New → Blueprint** reads the same settings from `render.yaml`.)
3. The first build takes about 5 minutes. The link is `https://<service name>.onrender.com`.

- The container loads the fresh scenario on start (`DEMO_SCENARIO`), and anyone with the link can use the Demo
  menu (`DEMO_CONTROLS=on`): fine for a team link, but one person's reset affects everyone.
- The free service sleeps after 15 minutes without visitors; the next visit waits about a minute, and the data is
  back to the fresh scenario. Open the link 1–2 minutes before a demo.
- A service made from a public repository URL does not redeploy by itself: after new commits, click
  **Manual Deploy → Deploy latest commit**.
- Without `OPENROUTER_API_KEY` (add it under **Environment**, never in the repo) the assistant quotes approved answers.

## Limits and risks

- **No login.** Anyone with the link can switch roles and act in the demo. Share the link only in the course
  Teams chat. Stop the tunnel when a session ends.
- **Demo reset and clock are presenter-only on a shared link.** With `--tunnel` or `--lan`, `serve.sh` sets
  `DEMO_CONTROLS=local`: `POST /api/demo/reset` and `PUT /api/demo/today` answer 403 to visitors, the demo menu shows
  the date and scenario read-only, and `/docs` is not published. Reset or move the clock from the serving machine at
  `http://127.0.0.1:8000`, or restart with `--reset=<scenario>`. `DEMO_CONTROLS=off` blocks everyone; `on` allows
  everyone (not recommended on a public link).
- **Quick tunnels are a free testing service** with no uptime guarantee. The link changes on every restart.
- **Model costs** are capped twice: by the app (per visitor per minute and per day) and by the credit limit on
  the key. `curl -s http://127.0.0.1:8000/api/assistant/status` shows today's model answers against the cap.
  It never shows the key.
- **One process only.** Do not add uvicorn workers: the assistant's caps are counted in memory, so more workers
  would multiply them.
- **Submission zip:** build it from git, for example `git archive --format=zip -o source.zip HEAD`. Then `.env`
  files, databases and `node_modules` cannot get in. The key is never in the repo, so it is never in the zip.

## When something goes wrong

| What you see | What to do |
|---|---|
| `port 8000 is already in use` | Stop the other program, or run with `PORT=8001` |
| `cloudflared gave no link` and a log | Check the internet connection. If `~/.cloudflared/config.yml` (or `.yaml`) exists from another project, move it away and try again |
| The link shows a Cloudflare error page | Wait a minute after start. If it stays, restart `serve.sh` and use the new link |
| Assistant says "approved answers only" | Run `scripts/serve.sh --check` and look at the key-file lines. Restart after you edit the key file |
| An answer says "Model limit reached" | A cap was reached. Wait for the next minute or day, or raise the cap in the key file and restart |
