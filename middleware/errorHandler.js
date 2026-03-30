export function notFoundHandler(req, res, _next) {
  return res.status(404).json({ message: `Route not found: ${req.originalUrl}` });
}

export function errorHandler(err, _req, res, _next) {
  const statusCode = err.statusCode || 500;
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    console.error(err);
  }

  return res.status(statusCode).json({
    message: statusCode >= 500 && isProd ? "Internal server error" : err.message,
  });
}
