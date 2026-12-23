import mongoose from "mongoose";

const mediaAssetSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    mimeType: { type: String, required: true },
    data: { type: String, required: true }, // base64 payload (không kèm tiền tố data:)
    size: { type: Number, required: true, min: 1 },
    uploadedBy: { type: Number, required: true },
  },
  { versionKey: false, timestamps: true }
);

export const MediaAsset = mongoose.model("MediaAsset", mediaAssetSchema);
