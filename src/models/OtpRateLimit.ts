import mongoose, { Schema } from 'mongoose';

/**
 * Fixed-window counters for the email OTP limits (lib/rateLimit.ts), in MongoDB
 * so every server instance shares them. A window's document is removed by the
 * TTL index once the window is over.
 */
export interface IOtpRateLimit {
  key: string;
  windowStart: Date;
  count: number;
  expiresAt: Date;
}

const OtpRateLimitSchema = new Schema<IOtpRateLimit>(
  {
    key: { type: String, required: true },
    windowStart: { type: Date, required: true },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'otp_rate_limits' }
);

OtpRateLimitSchema.index({ key: 1, windowStart: 1 }, { unique: true });
OtpRateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default (mongoose.models.OtpRateLimit as mongoose.Model<IOtpRateLimit>) ||
  mongoose.model<IOtpRateLimit>('OtpRateLimit', OtpRateLimitSchema);
