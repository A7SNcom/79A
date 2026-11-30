declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    DAILY_SCHEDULER_EMAIL?: string;
  }
}
