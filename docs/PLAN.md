# FoodOrder — Daily Session Plan

**Date:** 2026-12-22 (Tuesday)
**Sessions:** 5 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 12:15, 14:35, 16:18, 17:48, 19:24
- All start times inside 09:05-19:55, spaced >= 90 minutes, no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-21 (11:01/13:19/14:57/16:32/18:06).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-22-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-21 removed; protected jobs (planner, daily-progress) untouched.
- 2026-12-20 (Sunday) was a rest day — no sessions.

**Sunday is a rest day** - no sessions scheduled on Sundays.
