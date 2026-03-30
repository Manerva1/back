const SENSITIVE_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "$where",
  "$ne",
  "$eq",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$in",
  "$nin",
  "$regex",
]);

function sanitizeValue(value) {
  if (typeof value === "string") {
    return value.replace(/[<>]/g, "").trim();
  }

  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }

  if (value && typeof value === "object") {
    const sanitized = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(key)) continue;
      sanitized[key] = sanitizeValue(nestedValue);
    }
    return sanitized;
  }

  return value;
}

export function sanitizeInputs(req, _res, next) {
  if (req.body && typeof req.body === "object") {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === "object") {
    req.query = sanitizeValue(req.query);
  }
  next();
}

export function csrfOriginCheck(allowedOrigins = []) {
  const normalizedOrigins = allowedOrigins.filter(Boolean);
  const isLocalDevOrigin = (origin) =>
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
  return (req, res, next) => {
    const method = req.method.toUpperCase();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      return next();
    }

    const origin = req.get("origin");
    if (!origin) return next();

    const isAllowed =
      normalizedOrigins.some((allowed) => origin === allowed) ||
      (process.env.NODE_ENV !== "production" && isLocalDevOrigin(origin));
    if (!isAllowed) {
      return res.status(403).json({ message: "Invalid request origin" });
    }

    return next();
  };
}
