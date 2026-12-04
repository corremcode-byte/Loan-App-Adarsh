import mongoose, { Schema } from 'mongoose';

/**
 * The one live email OTP per email address (lib/emailOtp.ts). Only a keyed hash
 * of the code is stored (lib/otpCrypto.ts). MongoDB's TTL monitor removes a
 * document once `expiresAt` has passed (it runs about once a minute, so the
 * code checks `expiresAt` itself too).
 */
export interface IEmailOtp {
  email: string;
  codeHash: string;
  /** Codes checked against this OTP so far (wrong or right); at most MAX_ATTEMPTS. */
  attempts: number;
  expiresAt: Date;
  lastSentAt: Date;
}

const EmailOtpSchema = new Schema<IEmailOtp>(
  {
    email: { type: String, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
    lastSentAt: { type: Date, required: true },
  },
  { collection: 'email_otps', timestamps: true }
);

EmailOtpSchema.index({ email: 1 }, { unique: true });
EmailOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default (mongoose.models.EmailOtp as mongoose.Model<IEmailOtp>) ||
  mongoose.model<IEmailOtp>('EmailOtp', EmailOtpSchema);
