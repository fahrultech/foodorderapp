# FoodOrder - Daily Session Plan

**Date:** 2026-12-24 (Thursday)
**Sessions:** 4 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 11:08, 13:10, 15:49, 18:24
- All start times inside 09:05-19:55, spaced >= 90 minutes, no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-23 (09:47/16:25/18:13/19:44).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-24-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-23 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
