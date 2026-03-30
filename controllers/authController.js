import bcrypt from "bcryptjs";
import { z } from "zod";
import User from "../models/User.js";
import { sendEmail } from "../utils/sendEmail.js";
import { buildVerificationEmailTemplate } from "../utils/emailTemplates.js";
import {
  createAccessToken,
  createEmailVerificationToken,
  createRefreshToken,
  getRefreshCookieOptions,
  hashToken,
  verifyRefreshToken,
} from "../utils/tokens.js";
import { logSuspiciousActivity } from "../utils/securityLogger.js";

const SALT_ROUNDS = Number(process.env.BCRYPT_SALT_ROUNDS || 12);
const MAX_FAILED_ATTEMPTS = Number(process.env.MAX_FAILED_ATTEMPTS || 5);
const LOCK_WINDOW_MS = Number(process.env.ACCOUNT_LOCK_MINUTES || 15) * 60 * 1000;

const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().regex(passwordRegex, {
    message:
      "Password must be at least 8 chars and include upper/lowercase letters, number, and special char.",
  }),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

function getDevBypassEmails() {
  const raw = process.env.DEV_AUTH_BYPASS_EMAILS || "";
  return raw
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function sanitizeUser(userDoc) {
  const user = userDoc.toObject ? userDoc.toObject() : userDoc;
  delete user.password;
  delete user.__v;
  delete user.refreshTokenHash;
  delete user.refreshTokenExpiresAt;
  delete user.emailVerificationTokenHash;
  delete user.emailVerificationExpiresAt;
  return user;
}

async function dispatchVerificationEmail(user, req) {
  const { rawToken, tokenHash, expiresAt } = createEmailVerificationToken();

  user.emailVerificationTokenHash = tokenHash;
  user.emailVerificationExpiresAt = expiresAt;
  await user.save({ validateBeforeSave: false });

  const frontendBaseUrl = process.env.FRONTEND_URL || "http://localhost:5173";
  const verifyUrl = `${frontendBaseUrl}/verify-email?token=${rawToken}`;
  const html = buildVerificationEmailTemplate({ name: user.name, verifyUrl });
  await sendEmail(user.email, "Verify your RafeeKy account", html);

  logSuspiciousActivity("verification_email_sent", req, {
    userId: user._id,
    email: user.email,
  });
}

function normalizeRole(userType) {
  if (userType === "student") return "customer";
  return userType;
}

async function registerByType(req, res, userType) {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: "Invalid registration payload",
      errors: parsed.error.flatten(),
    });
  }

  const { name, email, password } = parsed.data;
  const normalizedEmail = normalizeEmail(email);

  const existing = await User.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    return res.status(409).json({ message: "Email is already registered" });
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const payload = {
    userType,
    name,
    email: normalizedEmail,
    password: passwordHash,
    isVerified: false,
  };

  if (userType === "store") {
    payload.storeName = name;
  }

  const user = await User.create(payload);
  await dispatchVerificationEmail(user, req);

  return res.status(201).json({
    message: "Registration successful. Please verify your email before login.",
    requiresEmailVerification: true,
    user: { _id: user._id, email: user.email, name: user.name, role: normalizeRole(user.userType) },
  });
}

export const registerCustomer = async (req, res) => {
  try {
    return await registerByType(req, res, "customer");
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "Email is already registered" });
    }
    console.error("registerCustomer error", error);
    return res.status(500).json({ message: "Unable to register user" });
  }
};

export const registerStore = async (req, res) => {
  try {
    const expectedSecret = process.env.ADMIN_REGISTRATION_SECRET;
    const providedSecret = req.get("x-admin-secret") || req.body?.adminSecret;
    if (!expectedSecret || providedSecret !== expectedSecret) {
      return res.status(403).json({ message: "Store registration is not allowed publicly" });
    }
    return await registerByType(req, res, "store");
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "Email is already registered" });
    }
    console.error("registerStore error", error);
    return res.status(500).json({ message: "Unable to register store" });
  }
};

export const registerAdmin = async (req, res) => {
  try {
    const expectedSecret = process.env.ADMIN_REGISTRATION_SECRET;
    const providedSecret = req.get("x-admin-secret") || req.body?.adminSecret;
    if (!expectedSecret || providedSecret !== expectedSecret) {
      return res.status(403).json({ message: "Admin registration is not allowed" });
    }
    return await registerByType(req, res, "admin");
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "Email is already registered" });
    }
    console.error("registerAdmin error", error);
    return res.status(500).json({ message: "Unable to register admin" });
  }
};

export const verifyEmail = async (req, res) => {
  try {
    const rawToken = String(req.query.token || req.params.token || "").trim();
    if (!rawToken) {
      return res.status(400).json({ message: "Verification token is required" });
    }

    const tokenHash = hashToken(rawToken);
    const user = await User.findOne({
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpiresAt: { $gt: new Date() },
    });

    if (!user) {
      return res.status(400).json({ message: "Invalid or expired verification token" });
    }

    user.isVerified = true;
    user.emailVerificationTokenHash = null;
    user.emailVerificationExpiresAt = null;
    await user.save({ validateBeforeSave: false });

    return res.json({ message: "Email verified successfully" });
  } catch (error) {
    console.error("verifyEmail error", error);
    return res.status(500).json({ message: "Unable to verify email" });
  }
};

export const resendVerificationEmail = async (req, res) => {
  try {
    const email = normalizeEmail(String(req.body?.email || ""));
    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res
        .status(200)
        .json({ message: "If this email exists, a verification message has been sent." });
    }

    if (user.isVerified) {
      return res.status(200).json({ message: "Email is already verified" });
    }

    await dispatchVerificationEmail(user, req);
    return res.json({ message: "Verification email sent" });
  } catch (error) {
    console.error("resendVerificationEmail error", error);
    return res.status(500).json({ message: "Unable to resend verification email" });
  }
};

export const login = async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid email or password format" });
    }

    const email = normalizeEmail(parsed.data.email);
    const { password } = parsed.data;

    const user = await User.findOne({ email }).select("+refreshTokenHash +refreshTokenExpiresAt");
    if (!user) {
      logSuspiciousActivity("login_unknown_email", req, { email });
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (user.lockUntil && user.lockUntil > new Date()) {
      logSuspiciousActivity("login_locked_account", req, { userId: user._id, email });
      return res
        .status(423)
        .json({ message: "Account temporarily locked due to failed login attempts" });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_WINDOW_MS);
      }
      await user.save({ validateBeforeSave: false });

      logSuspiciousActivity("login_invalid_password", req, {
        userId: user._id,
        email,
        failedLoginAttempts: user.failedLoginAttempts,
      });
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // Development-only bypass:
    // Allows selected test emails to login without email verification.
    // This block is disabled in production by design.
    const isDevEnv = process.env.NODE_ENV !== "production";
    const devBypassEnabledForUser =
      isDevEnv && getDevBypassEmails().includes(email);

    if (!user.isVerified && !devBypassEnabledForUser) {
      return res.status(403).json({
        message: "Email verification required",
        requiresEmailVerification: true,
      });
    }

    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    user.lastLoginAt = new Date();

    const accessToken = createAccessToken(user);
    const refresh = createRefreshToken(user._id);

    user.refreshTokenHash = refresh.tokenHash;
    user.refreshTokenExpiresAt = refresh.expiresAt;
    await user.save({ validateBeforeSave: false });

    res.cookie("refreshToken", refresh.token, getRefreshCookieOptions());

    return res.json({
      message: "Login successful",
      token: accessToken,
      accessToken,
      devBypassEmailVerification: devBypassEnabledForUser,
      user: {
        ...sanitizeUser(user),
        role: normalizeRole(user.userType),
        storeId: user.userType === "store" ? user._id : null,
      },
    });
  } catch (error) {
    console.error("login error", error);
    return res.status(500).json({ message: "Unable to login" });
  }
};

export const refreshAccessToken = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (!refreshToken) {
      return res.status(401).json({ message: "Refresh token missing" });
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch (_error) {
      logSuspiciousActivity("refresh_invalid_jwt", req);
      return res.status(401).json({ message: "Invalid refresh token" });
    }

    const user = await User.findById(decoded.id).select("+refreshTokenHash +refreshTokenExpiresAt");
    if (!user || !user.refreshTokenHash || !user.refreshTokenExpiresAt) {
      return res.status(401).json({ message: "Invalid refresh token" });
    }

    if (user.refreshTokenExpiresAt < new Date()) {
      return res.status(401).json({ message: "Refresh token expired" });
    }

    if (hashToken(refreshToken) !== user.refreshTokenHash) {
      logSuspiciousActivity("refresh_token_reuse_detected", req, { userId: user._id });
      user.refreshTokenHash = null;
      user.refreshTokenExpiresAt = null;
      await user.save({ validateBeforeSave: false });
      return res.status(401).json({ message: "Refresh token invalidated" });
    }

    const accessToken = createAccessToken(user);
    const nextRefresh = createRefreshToken(user._id);

    user.refreshTokenHash = nextRefresh.tokenHash;
    user.refreshTokenExpiresAt = nextRefresh.expiresAt;
    await user.save({ validateBeforeSave: false });

    res.cookie("refreshToken", nextRefresh.token, getRefreshCookieOptions());

    return res.json({
      message: "Token refreshed",
      token: accessToken,
      accessToken,
    });
  } catch (error) {
    console.error("refreshAccessToken error", error);
    return res.status(500).json({ message: "Unable to refresh token" });
  }
};

export const logout = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (refreshToken) {
      let decoded = null;
      try {
        decoded = verifyRefreshToken(refreshToken);
      } catch {
        decoded = null;
      }

      if (decoded?.id) {
        await User.findByIdAndUpdate(decoded.id, {
          $set: { refreshTokenHash: null, refreshTokenExpiresAt: null },
        });
      }
    }

    res.clearCookie("refreshToken", getRefreshCookieOptions());
    return res.json({ message: "Logged out successfully" });
  } catch (error) {
    console.error("logout error", error);
    return res.status(500).json({ message: "Unable to logout" });
  }
};

export const me = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });

    return res.json({
      user: {
        ...sanitizeUser(user),
        role: normalizeRole(user.userType),
        storeId: user.userType === "store" ? user._id : null,
      },
    });
  } catch (_error) {
    return res.status(500).json({ message: "Unable to fetch user" });
  }
};
