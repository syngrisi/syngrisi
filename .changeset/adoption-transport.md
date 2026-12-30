---
"@syngrisi/core-api": patch
"@syngrisi/syngrisi": patch
---

Accept API base URLs with or without a trailing slash. The bundled Docker Compose deployment now keeps the MongoDB port internal. Use the Compose network for database access or configure an explicit local override if needed.

Finish sessions immediately when all recorded checks have completed, and reduce MongoDB reads for visual checks. Await all check requests before ending a session.
