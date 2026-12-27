# FoodOrder - Daily Session Plan

**Date:** 2026-12-28 (Monday)
**Sessions:** 5 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 11:44, 14:13, 15:43, 17:18, 19:15
- All start times inside 09:05-19:55, spaced >= 90 minutes (gaps 149/90/95/117), no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-26 (4 sessions: 13:54/16:33/18:05/19:55).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-28-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-26 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
