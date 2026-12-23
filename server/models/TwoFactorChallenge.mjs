import mongoose from "mongoose";

const twoFactorChallengeSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    otpHash: { type: String, required: true },
    attempts: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { versionKey: false, timestamps: true }
);

export const TwoFactorChallenge = mongoose.model("TwoFactorChallenge", twoFactorChallengeSchema);
