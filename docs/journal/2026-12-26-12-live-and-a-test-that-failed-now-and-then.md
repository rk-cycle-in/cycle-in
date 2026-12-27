# 2026-12-26 (12): live, and a test that failed now and then

**The helper and the free sample are live** (#190), after [the last entry](2026-12-26-11-the-free-sample-goes-live.md). As a new visitor, the Ask page offered 12 free messages, answered a real
question in 2 seconds, and counted it. It took 4 ms of computing.

**The merge didn't deploy at first.** On `main`, a test in `src/core/categories.test.ts` failed: it tries random web addresses, and made up `https://."/`, which `researchUrl` took. It passed when run
again. It was known, and offered as a small fix.

- **The fix:** a site's name has to be letters, digits and hyphens between dots, as the browser writes it. Before, anything with a dot in it would do. Addresses in other alphabets still work, since the
  browser writes those that way too.
- **It wasn't a hole:** the address is made safe where it's shown.
- **Checked:** with 100,000 random addresses the old check fails after about 2,250, and the new one never does.
