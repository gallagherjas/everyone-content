<div align="center">

# everyone-content

<img src="frontend/public/brand/mascot.png?v=2" alt="everyone-content mascot" width="96" />

**A local-first workbench for multi-account content operations**: discover topic material through the Douyin Index, ground decisions in per-account profiles, and complete the whole collect → select → review → write process faster and with higher quality.

[![License: AGPL v3](https://img.shields.io/badge/license-AGPLv3-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A524-green)
![Local-first](https://img.shields.io/badge/data-local--first-orange)
[![CI](https://github.com/gallagherjas/everyone-content/actions/workflows/ci.yml/badge.svg)](https://github.com/gallagherjas/everyone-content/actions/workflows/ci.yml)

[简体中文](README.md) | English

</div>


## What problem it solves

People running multiple content accounts face three scattered things: topic choices come from scrolling feeds, account positioning lives in their head, and evidence never lines up with data. everyone-content pulls them into one local system:

- **Collection with facts**: per-account keywords and exclusion words pull topics, videos, and creator boards from the Douyin Index, and tracked bloggers add their works and daily stats, driving topic choices with real data instead of guesswork and vibes.
- **Decisions with a profile**: each account maintains a seven-part profile (positioning, persona, audience, conversion, strategy, format, boundaries), checked item by item during topic review to keep every topic aligned with the account's positioning and goals.
- **Writing in your style**: start by collecting at least 3 of your own scripts (300+ characters in total); drafts are generated from your writing preferences and keep improving as more of your own writing comes in. The gate exists for better drafts — so the style keeps getting closer to yours and stays free of the AI flavor.
- **Operate your own channels**: follower counts, work metrics, snapshots, and publishing schedules share the workbench. See [Owned accounts and publishing](#owned-accounts-and-publishing).

Tip: the agent never picks topics for you, because it leans too heavily on historical data and lacks creativity — this project reviews topics, it does not generate them. We also hope you become a genuinely creative person: some ideas may be inspired by others, but never just trust the AI!!

## Quick start

Requires **Node.js 24+**, **Git**, and an agent that can read project instructions and local skills (such as Codex or Claude Code). The workbench supports macOS, Linux, and Windows. CI runs on Linux and Windows. QR login requires a local graphical desktop.

```sh
git clone https://github.com/gallagherjas/everyone-content.git
cd everyone-content
npm ci
npm --prefix frontend ci
npm run build:web
npm run web
```

Open http://127.0.0.1:8788. On first use, enter a name to create an account. Opening an existing workbench in a new browser selects the first active account when available. Use Account → Account Management to switch. If the port is in use, follow [`.env.example`](.env.example) and set `WEB_PORT=8789` in the project directory's `.env` file. Start the server and open http://127.0.0.1:8789.

Open an agent conversation in the project directory and try either of these requests.

- Start the project and show me how to use it.
- Set up an account, complete its profile, and configure Douyin Index collection.

## Core flow

1. **Set up an account.** Create or select an account, publish its completed profile, connect to the Douyin Index, and save keywords and exclusion words. For an existing account, resume from the missing steps. 
2. **Collect.** Run topic, video, or tracked creator collection from Collect → Overview. Set separate schedules in Collect → Schedule. You can ask the agent to collect for a specific account.
3. **Pick topics yourself.** Browse the leaderboard in Index → Videos, watch the videos on the platform, and decide which topics to pursue.
4. **Ask the agent to review a topic.** Once the completed profile is published, submit a **title, target audience, and one-line value**. The agent checks account fit, consistency, and specificity. You can include reference videos.
5. **Write on demand.** Before drafting or editing, provide 3 of your own video scripts with at least 300 characters of body text in total. 

## Multi-account

Each account is an independent local workspace for content operations, with a name you choose. Keywords, index authorization, exclusion words, profiles, and collection results are maintained per account. New accounts start blank.

## Owned accounts and publishing

Install Google Chrome locally. In Collect → Connections, open the platform login, sign in in the dedicated Chrome window, and check the login. Each workspace and platform has its own browser profile. WeChat Channels confirms login through its creator dashboard; its platform ID is optional. Other platforms require a confirmed ID when automatic detection is unavailable. Save the X username in each platform's account settings.

| Capability | Coverage |
|---|---|
| Followers, registered-work metrics, publishing form filling, platform scheduling | Bilibili, Douyin, Xiaohongshu, WeChat Channels, YouTube, X, Instagram |
| Discover the account's full work list | Bilibili, Douyin, Xiaohongshu |
| Associate works on other platforms | Register a URL in Data → Owned Works or retrieve the publishing record; WeChat Channels keeps status and reads metrics in its creator dashboard |

Collect data from Collect → Overview to save follower and work snapshots, configure Beijing-time schedules in Collect → Schedule, and inspect platform task logs in Collect → Logs. Schedules run while the workbench is open and follow the [collection policy](lib/platforms.ts). Growth uses actual calendar dates; stale data shows its date and unavailable metrics stay empty. Previous overview history is retained, while each new browser binding starts a separate dataset.

In Publishing → Register project, choose the project directory, then pick the video from it. Landscape 4:3, portrait 3:4 and 16:9 covers are optional, and each platform uses the ratios it supports. Video and covers must stay inside that directory; MP4/MOV files need moov before media data. Select the platforms and write the shared copy: the title and description apply to every selected platform, and tags apply to platforms with tags or topics. Use "Edit separately" on a platform when its copy exceeds a length limit or needs different wording. Once validation passes, start filling immediately, choose a scheduled publication time, or set a start time for automatic filling.

Review and submit in each platform's dedicated Chrome window, then retrieve publishing records to associate works. Projects show current metrics, cumulative trends, and observed samples near days 1, 3, and 7; missing samples remain pending. Check interrupted uploads before allowing another upload. Automatic filling missed on an earlier date requires manual action.

Adapters reuse public Maitian sources. See [vendor/maitian](vendor/maitian/README.md) for provenance and local changes. New platforms declare their metadata and adapters; the UI exposes their supported capabilities.

## Privacy & data boundaries

- The SQLite database, runtime data, and Git profile history stay on your computer. Login and collection connect to the relevant platforms.
- Keep `.env`, login sessions, and authorization files local and out of Git commits. The application reads session and authorization files locally.
- Writing preferences and originals are stored per account under local `runtime/writing/`, with count and size caps. On systems with POSIX permissions, the workbench saves session and writing corpus files with mode `0600`.
- Reviews and drafts are delivered in conversation; the workbench has no registration entry.
- UI times are interpreted as Beijing time; the database stores UTC.
- **Usage boundary**: this project is for data collection and inspiration only — plagiarism and imitation are rejected. Collected topics, videos, and creator data serve only as factual references for topic selection; keep your own work independent and original.
- **Disclaimer**: this project connects to the Douyin Index through the official login window for personal research on your own accounts. You are responsible for complying with platform terms and local law; keep the built-in rate limits enabled.

## Contributing

Run checks matching your change: `npm test`, `npm run typecheck`, `npm run build:web`. Maintain skill sources in `skills/`. The files in `.agents/skills/` are synchronized copies used for agent discovery, and tests verify that they match.

## License

[AGPL-3.0](LICENSE)
