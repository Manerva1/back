import Order from "../models/Order.js";
import { io } from "../server.js"; // اهو هنا بتحطي السطر ده

export const createOrder = async (req, res) => {
  try {
    const newOrder = await Order.create({
      userId: req.user.id,
      items: req.body.items,
      total: req.body.total,
    });

    // بعد حفظ الأوردر
    io.emit("admin:new-order", newOrder); // هنا بالضبط

    res.status(201).json({ message: "Order created", order: newOrder });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
