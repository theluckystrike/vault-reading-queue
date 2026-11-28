---
title: Local-First Sync Architecture
reading_status: to-read
reading_priority: high
author: M. Kleppmann
tags:
  - local-first
  - architecture
---

# Local-First Sync Architecture

Local-first software keeps the primary copy of user data on the device so reads and writes happen instantaneously without waiting for a server round trip. Background synchronization merges edits across devices when connectivity returns.

Conflict-free replicated data types and operational transformation offer different trade-offs for text editing, structured documents, and offline merge predictability.
