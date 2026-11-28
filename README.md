<div align="center">

<img src="public/icons/icon-192.png" alt="NetPulse logo" width="96" height="96">

# NetPulse

**Track your internet speed over time, separately for your local ISP network and for the wider internet.**

![Node.js 20](https://img.shields.io/badge/Node.js-20-339933?logo=nodedotjs&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![ZimaOS / CasaOS](https://img.shields.io/badge/ZimaOS%20%2F%20CasaOS-ready-4c8bf5)

</div>

---

## Overview

NetPulse runs speed tests on a schedule and keeps the history, so you can see how your connection really behaves over days and weeks instead of relying on a single test.

Each run measures two things:

- **Local network**: the speed to a nearby server on your ISP's own network, for example the local exchange (BDIX in Bangladesh).
- **Global internet**: the speed to an overseas server, which shows what you get for international traffic.

Results appear on a dashboard with gauges, averages and history charts. If you enter the speeds of your ISP plan, NetPulse also shows how much of the plan you are actually getting.

## Screenshots

| Dashboard | History charts |
| :---: | :---: |
| ![Dashboard](docs/screenshots/dashboard.png) | ![History charts](docs/screenshots/history.png) |

![Login page](docs/screenshots/login.png)

> The screenshots show sample data created for this documentation, because the speed tests need a live internet connection.

## Features

- Two separate tests per run, local and global, run one after the other and never at the same time.
- Live gauges for download and upload, plus latency and jitter.
- Optional ISP plan speeds, which add a plan marker to the gauges and colour the cards by how close you are to the plan.
- Automatic scheduling, from every 15 minutes up to every 24 hours.
- Run both tests, only the local test, or only the global test, on demand.
- History charts for 1 hour, 24 hours, 1 week, 1 month, 3 months or all time.
- A table of recent tests that you can filter by server.
- Automatic cleanup of old results (90 days by default).
- Password-protected, with the password set on first visit or fixed through an environment variable.
- Installable as a web app (manifest and service worker included).

## How it works

```mermaid
flowchart LR
    Browser["Browser<br/>dashboard"] -->|"Run now, settings"| API["NetPulse server<br/>Express on port 3000"]
    Timer["Scheduler<br/>(optional)"] --> Runner
    API --> Runner["Test runner"]
    Runner -->|"1. global test"| MLab["M-Lab NDT7<br/>overseas server"]
    Runner -->|"2. local test"| Ookla["Ookla speedtest CLI<br/>nearest ISP server"]
    Ookla -.->|"fallback if it fails"| CF["Cloudflare<br/>speed test"]
    Runner --> DB[("data/db.json<br/>results and settings")]
    API --> Auth[("data/auth.json<br/>password hash")]
```

### Test engines

| Test | Engine | Notes |
| --- | --- | --- |
| Global | M-Lab NDT7 | Measures against an overseas server. |
| Local | Ookla speedtest CLI | Downloaded automatically into `data/bin` the first time a local test runs, so the server needs internet access at that moment. Its use is subject to [Ookla's terms](https://www.speedtest.net/about/eula). |
| Local (fallback) | Cloudflare speed test | Used only if the Ookla test fails. The server name shown with the result tells you which engine ran. |

## Project structure

```text
netpulse/
├── server/
│   ├── index.js                  Express server
│   ├── auth.js                   Password handling and sessions
│   ├── db.js                     JSON storage and settings
│   ├── runner.js                 Runs the global and local tests
│   ├── scheduler.js              Automatic test schedule
│   ├── mlabSpeedtest.js          Global test (M-Lab NDT7)
│   ├── ooklaSpeedtest.js         Local test (Ookla CLI)
│   ├── cloudflareSpeedtest.js    Local test fallback
│   ├── localSpeedtest.js         Chooses the local engine
│   └── routes/
│       ├── tests.js              Test results and run API
│       └── settings.js           Settings API
├── public/                       Web interface
│   ├── index.html                Dashboard and settings
│   ├── login.html                Login page
│   ├── manifest.json             Web app manifest
│   ├── sw.js                     Service worker
│   ├── css/
│   ├── js/
│   └── icons/
├── package.json
├── package-lock.json
├── NetPulse compose.yaml         Docker Compose file for ZimaOS / CasaOS
├── .dockerignore
├── .gitignore
└── docs/
    └── screenshots/              Images used in this README
```

## Installation on ZimaOS or CasaOS

### 1. Copy the files to your server

Create the folder `/DATA/AppData/netpulse/app` on your server and copy these items into it. The `docs` folder and the compose file do not need to be copied.

```text
/DATA/AppData/netpulse/
├── app/
│   ├── server/              <- copy the whole folder
│   ├── public/              <- copy the whole folder
│   ├── package.json         <- copy
│   ├── package-lock.json    <- copy
│   └── node_modules/        <- created automatically on first start
└── data/                    <- created automatically
    ├── db.json                  results and settings
    ├── auth.json                password hash
    ├── bin/                     Ookla CLI, downloaded on first local test
    └── ookla-home/              small config files used by the Ookla CLI
```

### 2. Add the app

1. Open the **Custom Install** option in your ZimaOS or CasaOS dashboard.
2. Choose **Import** and paste the contents of `NetPulse compose.yaml`.
3. Replace `your-time-zone` in the `TZ` line with your own time zone, for example `Asia/Dhaka`.
4. Optionally set `APP_PASSWORD`.
5. Click **Install**.

The first start downloads the dependencies, so it needs an internet connection and can take a minute or two. After that, open `http://<server-ip>:8091`.

> **Port note:** the compose file publishes NetPulse on host port `8091`, the same port used by the LanDrop compose file. If you run both apps, change the first number in one of the `ports` entries.

### 3. Create your password

If you did not set `APP_PASSWORD`, the app asks you to create a password the first time you open it.

## Configuration

### Environment variables

| Variable | Default in compose | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port inside the container. The compose file publishes it on host port `8091`. |
| `DATA_DIR` | `/app/data` | Folder where results, settings and the password hash are stored. |
| `TZ` | `your-time-zone` | Container time zone. Replace the placeholder with your own. |
| `APP_PASSWORD` | empty | If set, this password is used for the interface. If empty, you create the password in the browser on first visit. |

### Settings in the interface

Open **Settings** in the top bar to change these.

| Setting | Default | Description |
| --- | --- | --- |
| Schedule | off | Turn automatic tests on or off. |
| Interval | 1 hour | How often scheduled tests run: 15 or 30 minutes, 1, 3, 6, 12 or 24 hours. |
| Data retention | 90 days | Results older than this are removed automatically. |
| ISP plan, local | not set | Download and upload speed of your plan for the local network, in Mbps. |
| ISP plan, global | not set | Download and upload speed of your plan for the internet, in Mbps. |
| Clear all history | | Deletes every stored result. |

## Usage

1. Open the dashboard and click **Run test now** for a first measurement. Use the small menu next to the button to run only the local or only the global test.
2. Enter your ISP plan speeds in **Settings** if you want the plan markers and health colours.
3. Turn on the schedule to build up history.
4. Use the range selectors above the charts to look at a day, a week or longer.

## Data and backups

All data is in the `data` folder. To back up NetPulse, copy `/DATA/AppData/netpulse/data`. The `bin` and `ookla-home` folders can be left out, because they are recreated automatically.

## Security notes

- The dashboard and API require a login. Use a strong password.
- The server needs outbound internet access to run tests and to download the Ookla CLI the first time.
- If you expose the app outside your home network, put it behind HTTPS, for example with a reverse proxy.

## Run without Docker

You need Node.js 20 or newer.

```bash
npm install --omit=dev
PORT=3000 node server/index.js
```

Open `http://localhost:3000`. Data is stored in a `data` folder inside the project unless you set `DATA_DIR`.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| The page does not load right after installing | The first start is downloading dependencies. Wait a minute and refresh. |
| The local test fails the first time | The Ookla CLI is downloaded on first use. Make sure the server has internet access, then run it again. |
| Local results show a different server than expected | If Ookla fails, the Cloudflare fallback runs. The server name next to the result shows which engine was used. |
| The port is already in use | Another app uses `8091`. Change the first number in the `ports` entry. |
| No automatic tests appear | The schedule is off by default. Turn it on in **Settings**. |
