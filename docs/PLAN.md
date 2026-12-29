# FoodOrder - Daily Session Plan

**Date:** 2026-12-30 (Wednesday)
**Sessions:** 5 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 09:08, 12:38, 14:21, 16:50, 19:39
- All start times inside 09:05-19:55, spaced >= 90 minutes (gaps 210/103/149/169), no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-29 (5 sessions: 13:28/15:17/16:49/18:20/19:50).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-30-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-29 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
