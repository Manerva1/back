// backend/socketOrders.js
import { io, onlineSockets } from "./server.js"; // استيراد الـ io والـ map

export const initOrderSocket = () => {
  io.on("connection", (socket) => {
    console.log("✅ Order Socket connected:", socket.id);

    // تسجيل البائع للـ Notifications
    socket.on("register_seller", (sellerId) => {
      onlineSockets.set(String(sellerId), socket.id);
      console.log("Seller registered for orders:", sellerId);
    });

    socket.on("disconnect", () => {
      console.log("❌ Order Socket disconnected:", socket.id);
      for (const [uid, sid] of onlineSockets.entries()) {
        if (sid === socket.id) onlineSockets.delete(uid);
      }
    });
  });
};
