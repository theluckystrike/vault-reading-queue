---
# Core systems paper
title: Distributed Consensus Notes
reading_status: reading
reading_priority: high
reading_progress: 50
author: L. Lamport
tags:
  - systems
  - consensus
---

# Distributed Consensus Notes

Replicated state machines rely on deterministic transitions and fault-tolerant agreement protocols. Even when network partitions delay or drop packets, a quorum of replicas can safely commit the next log entry without diverging.

Understanding the distinction between safety and liveness helps teams reason about leader elections, timeouts, and recovery after node restarts.

```ts
// Code blocks are excluded from the readable word count
export function quorumSize(nodes: number): number {
	return Math.floor(nodes / 2) + 1;
}
```

When reviewing consensus papers, trace a three-node failure scenario step by step before reading the proof appendix.
