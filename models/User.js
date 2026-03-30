import mongoose from "mongoose";

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userSchema = new mongoose.Schema(
  {
    userType: {
      type: String,
      enum: ["customer", "student", "store", "admin"],
      required: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      lowercase: true,
      match: [emailRegex, "Invalid email format"],
    },
    password: { type: String, required: true },

    university: { type: String },
    faculty: { type: String },
    grade: { type: String },
    profileImage: { type: String },
    storeName: { type: String },

    likedProducts: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "MarketplaceProduct",
      },
    ],

    isVerified: { type: Boolean, default: false, index: true },
    emailVerificationTokenHash: { type: String, default: null },
    emailVerificationExpiresAt: { type: Date, default: null },

    refreshTokenHash: { type: String, default: null, select: false },
    refreshTokenExpiresAt: { type: Date, default: null, select: false },

    failedLoginAttempts: { type: Number, default: 0 },
    lockUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.pre("save", function normalizeEmail(next) {
  if (this.email) this.email = this.email.trim().toLowerCase();
  next();
});

userSchema.index({ email: 1 }, { unique: true });

export default mongoose.model("User", userSchema);
