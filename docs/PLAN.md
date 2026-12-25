# FoodOrder - Daily Session Plan

**Date:** 2026-12-26 (Saturday)
**Sessions:** 4 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 13:54, 16:33, 18:05, 19:55
- All start times inside 09:05-19:55, spaced >= 90 minutes (gaps 159/92/110), no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-25 (5 sessions: 10:16/13:36/16:46/18:24/19:55).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-26-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-25 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
