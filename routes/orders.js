
import express from "express";
import MarketplaceOrder from "../models/MarketplaceOrder.js";
import MarketplaceProduct from "../models/MarketplaceProduct.js";
import ProductVariant from "../models/ProductVariant.js";
import Coupon from "../models/Coupon.js";
import auth from "../middleware/authMiddleware.js";
import { io } from "../server.js"; // مهم!
import { readSettings } from "../utils/settings.js";
import { sendEmail } from "../utils/sendEmail.js";

const router = express.Router();

const normalizeWhatsAppNumber = (raw, defaultCountryCode = "20") => {
  if (!raw) return "";
  let s = String(raw).trim().replace(/[^\d+]/g, "");
  if (!s) return "";
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("00")) s = s.slice(2);
  if (s.startsWith("0")) s = `${defaultCountryCode}${s.replace(/^0+/, "")}`;
  return s;
};

const buildOrderWhatsAppMessage = ({ orderId, customerName, customerPhone, products, total, address }) => {
  const lines = [
    "New Order",
    `Order ID: ${orderId}`,
    `Customer: ${customerName || "-"}`,
    `Phone: ${customerPhone || "-"}`,
    "Products:",
    ...products.map((p) => `- ${p.name} x${p.quantity}`),
    `Total: ${total} EGP`,
    `Address: ${address || "-"}`,
  ];
  return lines.join("\n");
};

// ================================
//  CREATE ORDER
// ================================
router.post("/create", auth, async (req, res) => {
  try {
    const { name, phone, address, cart, total, discount, coupon, paymentMethod } = req.body;

    if (!name || !phone || !address) {
      return res.status(400).json({ message: "Name, phone and address are required" });
    }

    if (!Array.isArray(cart) || cart.length === 0)
      return res.status(400).json({ message: "Cart is empty" });

    // ربط بيانات المنتجات
   const items = await Promise.all(
  cart.map(async (item) => {
    const product = await MarketplaceProduct.findById(item.productId);
    if (!product) return null;
    let variant = null;
    if (item.variantId) {
      variant = await ProductVariant.findOne({ _id: item.variantId, product: product._id });
    }

    const linePrice = typeof variant?.price === "number"
      ? variant.price
      : (typeof item.unitPrice === "number" ? item.unitPrice : product.price);

    return {
      product: product._id,
      variantId: variant?._id,
      variantLabel: item.variantLabel || variant?.label || "",
      selectedOptions: item.selectedOptions && typeof item.selectedOptions === "object" ? item.selectedOptions : {},
      quantity: item.quantity,
      price: linePrice,
      seller: product.seller,
      store: product.store,
    };
  })
);
const safeItems = items.filter(Boolean);
if (!safeItems.length) {
  return res.status(400).json({ message: "No valid items in cart" });
}

const order = await MarketplaceOrder.create({
  buyer: req.user.id,
  name,
  phone,
  address,
  total: parseFloat(total),
  discount: discount ? parseFloat(discount) : 0,
  coupon: coupon || null,
  finalTotal: parseFloat(total) - (discount ? parseFloat(discount) : 0),
  paymentMethod,
  products: safeItems,
});

// Update coupon usage if applied
if (coupon && coupon._id) {
  await MarketplaceOrder.db.collection('coupons').updateOne(
    { _id: coupon._id },
    { $inc: { usageCount: 1 } }
  );
}
// ✅ populate قبل الإرسال
await order.populate([
  { path: "products.product", select: "name price imageUrls" },
  { path: "products.variantId", select: "label attributes price imageUrls" },
  { path: "products.seller", select: "name" },
  { path: "buyer", select: "name phone" },
]);
    // 🔥 إرسال إشعار للأدمن
    io.emit("admin:new-order", order);

    // WhatsApp integration is intentionally disabled for now.
    // Keep this block commented for easy re-enable later.
    /*
    const settings = await readSettings().catch(() => ({}));
    const defaultCountryCode = process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || "20";
    const customerWhatsAppNumber = normalizeWhatsAppNumber(phone, defaultCountryCode);
    const adminWhatsAppNumber = normalizeWhatsAppNumber(settings?.adminWhatsAppNumber || process.env.ADMIN_WHATSAPP_NUMBER || "", defaultCountryCode);
    const productsForMessage = (order.products || []).map((it) => ({
      name: (it.product && it.product.name) ? it.product.name : "Product",
      quantity: Number(it.quantity || 1),
    }));
    const waMessage = buildOrderWhatsAppMessage({
      orderId: String(order._id),
      customerName: name,
      customerPhone: phone,
      products: productsForMessage,
      total,
      address,
    });
    const customerWhatsAppLink = customerWhatsAppNumber
      ? `https://wa.me/${customerWhatsAppNumber}?text=${encodeURIComponent(waMessage)}`
      : null;
    const adminWhatsAppLink = adminWhatsAppNumber
      ? `https://wa.me/${adminWhatsAppNumber}?text=${encodeURIComponent(waMessage)}`
      : null;
    */

    // send email to admin if configured (populate product names for readability)
    (async () => {
      try {
        const settings = await readSettings();
        const adminEmail = settings?.adminEmail;
        if (adminEmail) {
          // populate product and seller info on the created order so we can include names
          await order.populate([
            { path: 'products.product', select: 'name price' },
            { path: 'products.seller', select: 'name' }
          ]);

          const productsHtml = (order.products || []).map(it => {
            const prodName = it.product && it.product.name ? it.product.name : String(it.product || '')
            const sellerName = it.seller && it.seller.name ? ` (${it.seller.name})` : ''
            return `<li>${it.quantity} × ${prodName}${sellerName} — ${it.price} EGP</li>`
          }).join('');

          const html = `<h3>New Order</h3>
            <p><strong>Buyer:</strong> ${name}</p>
            <p><strong>Phone:</strong> ${phone}</p>
            <p><strong>Address:</strong> ${address}</p>
            <p><strong>Total:</strong> ${total} EGP</p>
            <ul>${productsHtml}</ul>
            <p>Order ID: ${order._id}</p>`;

          await sendEmail(adminEmail, 'New order received', html);
        }
      } catch (e) {
        console.error('Failed to send admin email', e);
      }
    })();

    // send confirmation email to buyer
    (async () => {
      try {
        const buyerEmail = req.user && req.user.email;
        if (!buyerEmail) return;

        // populate product and seller info for buyer email
        await order.populate([
          { path: 'products.product', select: 'name price imageUrls' },
          { path: 'products.seller', select: 'name' }
        ]);

        const productsHtmlBuyer = (order.products || []).map(it => {
          const prodName = it.product && it.product.name ? it.product.name : String(it.product || '')
          const img = it.product && it.product.imageUrls && it.product.imageUrls[0] ? `<img src="${it.product.imageUrls[0]}" alt="${prodName}" style="width:80px;height:80px;object-fit:cover;margin-right:8px;"/>` : '';
          const sellerName = it.seller && it.seller.name ? ` by ${it.seller.name}` : '';
          return `<li style="display:flex;align-items:center;padding:6px 0">${img}<div><div style="font-weight:600">${prodName}${sellerName}</div><div>${it.quantity} × ${it.price} EGP</div></div></li>`;
        }).join('');

        const frontend = process.env.FRONTEND_URL || 'http://localhost:5173';
        const orderLink = `${frontend}/orders/${order._id}`;

        const buyerHtml = `<h3>Thank you for your order, ${name}!</h3>
          <p>We've received your order and it is being processed.</p>
          <p><strong>Order ID:</strong> ${order._id}</p>
          <p><strong>Total:</strong> ${total} EGP</p>
          <ul style="list-style:none;padding:0;margin:0">${productsHtmlBuyer}</ul>
          <p>You can view your order details here: <a href="${orderLink}">${orderLink}</a></p>
          <p>We will notify you when the order is shipped.</p>`;

        await sendEmail(buyerEmail, 'Your order confirmation', buyerHtml);
      } catch (e) {
        console.error('Failed to send buyer confirmation email', e);
      }
    })();

    res.json({ message: "Order created", order, customerWhatsAppLink: null, adminWhatsAppLink: null });

  } catch (err) {
    console.log(err);
    res.status(500).json({ message: "Server error" });
  }
});


// ========== GET ALL ORDERS FOR ADMIN ==========
router.get("/admin/orders", auth, async (req, res) => {
  try {
  
      {/*   const orders = await MarketplaceOrder.find()
  .populate("buyer", "name phone address")
  .populate({
    path: "products.product",
    select: "name price seller",
    populate: { path: "seller", select: "name" }
  });
*/}
const orders = await MarketplaceOrder.find()
  .populate("buyer", "name phone address")
  .populate({
    path: "products.product",
    select: "name price seller",
    populate: { path: "seller", select: "name" }
  })
  .populate({ path: "products.variantId", select: "label attributes price imageUrls" })
  .populate({
    path: "products.seller",
    select: "name"
  });





    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: "Error fetching orders" });
  }
});

// ========== GET ORDERS FOR CURRENT USER ==========
router.get("/my", auth, async (req, res) => {
  try {
    // SwapHub orders (Order model may live elsewhere; using MarketplaceOrder for marketplace only)
    // If there is an Order model for swaphub, adapt accordingly. Here we fetch marketplace orders for buyer.
    const marketplaceOrders = await MarketplaceOrder.find({ buyer: req.user.id })
      .populate("buyer", "name phone address")
      .populate({
        path: "products.product",
        select: "name price seller imageUrls",
        populate: { path: "seller", select: "name" }
      })
      .populate({ path: "products.variantId", select: "label attributes price imageUrls" });

    // TODO: If there is a SwapHub Order model, fetch it here as well. For now return marketplace orders.
    res.json({ marketplaceOrders });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error fetching user orders" });
  }
});

// ========== UPDATE CURRENT USER ORDER (PENDING ONLY) ==========
router.put("/my/:id", auth, async (req, res) => {
  try {
    const order = await MarketplaceOrder.findOne({ _id: req.params.id, buyer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.status !== "pending") {
      return res.status(400).json({ message: "Only pending orders can be edited" });
    }

    const nextProducts = Array.isArray(req.body?.products) ? req.body.products : [];
    if (!nextProducts.length) {
      return res.status(400).json({ message: "Order must include at least one item" });
    }

    const mapped = await Promise.all(nextProducts.map(async (item) => {
      const product = await MarketplaceProduct.findById(item.productId || item.product);
      if (!product) return null;

      let variant = null;
      if (item.variantId) {
        variant = await ProductVariant.findOne({ _id: item.variantId, product: product._id });
        if (!variant) return null;
      }

      const qty = Math.max(1, Number(item.quantity || 1));
      const price = typeof variant?.price === "number"
        ? Number(variant.price)
        : Number(product.price || 0);

      return {
        product: product._id,
        variantId: variant?._id,
        variantLabel: item.variantLabel || variant?.label || "",
        selectedOptions: item.selectedOptions && typeof item.selectedOptions === "object" ? item.selectedOptions : {},
        quantity: qty,
        price,
        seller: product.seller,
        store: product.store,
      };
    }));

    const safeItems = mapped.filter(Boolean);
    if (!safeItems.length) return res.status(400).json({ message: "No valid order items" });

    order.products = safeItems;
    order.total = safeItems.reduce((sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 1), 0);
    if (typeof req.body?.name === "string") order.name = req.body.name;
    if (typeof req.body?.phone === "string") order.phone = req.body.phone;
    if (typeof req.body?.address === "string") order.address = req.body.address;
    await order.save();

    await order.populate([
      { path: "products.product", select: "name price imageUrls" },
      { path: "products.variantId", select: "label attributes price imageUrls" },
      { path: "products.seller", select: "name" },
      { path: "buyer", select: "name phone address" },
    ]);

    io.emit("admin:order-updated", order);
    return res.json({ message: "Order updated", order });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
});

// ========== DELETE CURRENT USER ORDER (PENDING ONLY) ==========
router.delete("/my/:id", auth, async (req, res) => {
  try {
    const order = await MarketplaceOrder.findOne({ _id: req.params.id, buyer: req.user.id });
    if (!order) return res.status(404).json({ message: "Order not found" });
    if (order.status !== "pending") {
      return res.status(400).json({ message: "Only pending orders can be deleted" });
    }
    await MarketplaceOrder.deleteOne({ _id: order._id });
    io.emit("admin:order-deleted", { _id: String(order._id) });
    return res.json({ message: "Order deleted" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
});
export default router;
