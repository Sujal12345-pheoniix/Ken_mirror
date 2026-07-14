# Dupli Enterprise Deployment Plan

This document details the multi-tenant SaaS cloud infrastructure plan for deploying **Dupli** to AWS.

---

## 1. System Topology

```mermaid
graph TD
    User[Learner Browser] -->|HTTPS| CDN[Cloudflare CDN Edge]
    CDN -->|Dynamic Routes| ALB[AWS Application Load Balancer]
    CDN -->|Static Assets / Fonts| S3[AWS S3 / Cloudflare R2 Store]

    ALB -->|API Traffic| K8s[EKS Cluster Node Groups]
    
    subgraph EKS Cluster
        Backend[Backend REST Pods]
        Workers[Crawler Queue Worker Pods]
    end

    Workers -->|Crawling Actions| TargetApp[Original Application Website]

    Backend -->|Metadata Queries| RDS[(AWS Aurora Postgres)]
    Backend -->|Jobs & State Caches| Redis[(AWS ElastiCache Redis Cluster)]
```

---

## 2. Infrastructure Specifications

### Global CDN & Static Asset Store
*   **Asset Mirroring**: Crawled stylesheets, fonts, icons, and media files are stored directly in **AWS S3** with **Cloudflare CDN** in front. This ensures sub-millisecond latencies for learners globally.
*   **Asset Rewrite Rules**: The simulation runtime intercepts the mirror's original asset links and rewrites them to resolve directly against CDN addresses, preventing any connection leakage back to live client servers.

### Container Orchestration (Kubernetes)
*   **Auto-scaling Pod Groups**:
    *   `dupli-backend`: Scaled based on HTTP request CPU thresholds.
    *   `dupli-crawler-worker`: Node groups running custom Playwright containers equipped with chromium instances. Scaled dynamically based on the length of queue logs in Redis.
*   **Isolation Policies**: Crawler pods run under restricted network namespace rules (NetworkPolicies) to prevent crawl loops or SSRF scanning on internal corporate IP addresses.

### Database Strategy
*   **Primary Relational Node**: **AWS Aurora Serverless v2 PostgreSQL** handles multi-tenant tables.
*   **Caching & Queue Broker**: **Redis** cluster handles:
    *   Rate limiting keys.
    *   Crawler job queues (BullMQ).
    *   Active session dynamic state storage.

---

## 3. Scalability & High Concurrency
1.  **Deduplicated Asset Hashing**: Before uploading crawled assets, a SHA-256 hash is computed. If the asset checksum already exists in the database metadata, the duplicate file upload is skipped, saving terabytes of S3 storage across mirroring cycles.
2.  **Read Replicas**: Dynamic simulation pages run queries mostly against read-only replicas to minimize write locks on Aurora Postgres.
3.  **Local State Interception**: Once the page and initial state payload are loaded by the learner's browser, all subsequent interaction network lookups (CRUD) are intercepted locally by `runtime.ts`. This reduces backend API server traffic by **90%**, as database queries only fire at the start and completion of a learning session.
