import mongoose from "mongoose";

const NotificationSchema = new mongoose.Schema({
  to: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  type: { type: String, enum: ["share_folder", "share_file"], required: true },
  folder: { type: mongoose.Schema.Types.ObjectId, ref: "Folder" },
  file: { type: mongoose.Schema.Types.ObjectId, ref: "StudyFile" },
  message: String,
  status: { type: String, enum: ["pending", "accepted", "rejected"], default: "pending" },
  createdAt: { type: Date, default: Date.now },
});

const Notification = mongoose.model("Notification", NotificationSchema);
export default Notification;
