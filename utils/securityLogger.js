export function logSuspiciousActivity(event, req, details = {}) {
  const payload = {
    event,
    ip: req.ip,
    ua: req.get("user-agent") || "unknown",
    path: req.originalUrl,
    method: req.method,
    timestamp: new Date().toISOString(),
    ...details,
  };

  console.warn("[SECURITY]", JSON.stringify(payload));
}
