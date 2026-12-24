# FoodOrder - Daily Session Plan

**Date:** 2026-12-25 (Friday)
**Sessions:** 5 (randomized count from 4/5/6)
**Times (Asia/Shanghai):** 10:16, 13:36, 16:46, 18:24, 19:55
- All start times inside 09:05-19:55, spaced >= 90 minutes (gaps 200/190/98/91), no :00/:30 minutes.
- Times generated fresh from an os.urandom-seeded RNG; pattern differs from 2026-12-24 (11:08/13:10/15:49/18:24).
- Each session runs as a one-shot cron job `foodorder-run-2026-12-25-HHMM` (deliver: local, workdir: /home/ubuntu/foodorderapp).
- Stale one-shot jobs from 2026-12-24 removed; protected jobs (planner, daily-progress) untouched.

**Sunday is a rest day** - no sessions scheduled on Sundays.
