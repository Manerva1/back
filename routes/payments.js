import express from 'express';
import MarketplaceOrder from '../models/MarketplaceOrder.js';
import { protect } from '../middleware/authMiddleware.js';
import { sendEmail } from '../utils/sendEmail.js';

const router = express.Router();

const PAYMOB_API = process.env.PAYMOB_API_BASE || 'https://accept.paymobsolutions.com/api';
const API_KEY = process.env.PAYMOB_API_KEY;
const INTEGRATION_ID = process.env.PAYMOB_INTEGRATION_ID; // numeric
const IFRAME_ID = process.env.PAYMOB_IFRAME_ID; // numeric

async function getAuthToken() {
  const url = `${PAYMOB_API}/auth/tokens`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: API_KEY }),
  });
  const j = await resp.json();
  return j.token;
}

// Create Paymob order and return redirect URL
router.post('/paymob/create', protect, async (req, res) => {
  try {
    const { orderId } = req.body;
    if (!orderId) return res.status(400).json({ message: 'orderId required' });

    const order = await MarketplaceOrder.findById(orderId);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    // Ensure API key present
    if (!API_KEY || !INTEGRATION_ID || !IFRAME_ID) return res.status(500).json({ message: 'Paymob not configured' });

  // populate product info for line items
  await order.populate({ path: 'products.product', select: 'name price' });

  // convert to cents
  const amountCents = Math.round((order.total || 0) * 100);

    const authToken = await getAuthToken();

    // create ecommerce order
    const orderResp = await fetch(`${PAYMOB_API}/ecommerce/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authToken,
        delivery_needed: false,
        amount_cents: amountCents,
        currency: 'EGP',
        merchant_order_id: String(order._id),
        items: (order.products || []).map(p => ({ name: (p.product && p.product.name) ? p.product.name : 'product', amount_cents: Math.round((p.price || 0) * 100), quantity: p.quantity || 1 }))
      }),
    });
    const orderJson = await orderResp.json();
    const paymobOrderId = orderJson.id;

    // create payment key
    const billingData = {
      email: req.user.email || '',
      first_name: req.user.name || '',
      phone_number: order.phone || '',
      apartment: '',
      floor: '',
      street: '',
      building: '',
      city: '',
      country: 'EG',
      postal_code: ''
    };

    const paymentKeyResp = await fetch(`${PAYMOB_API}/acceptance/payment_keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authToken,
        amount_cents: amountCents,
        expiration: 3600,
        order_id: paymobOrderId,
        billing_data: billingData,
        currency: 'EGP',
        integration_id: Number(INTEGRATION_ID),
      }),
    });
    const pkJson = await paymentKeyResp.json();
    const paymentToken = pkJson.token;

    const redirectUrl = `https://accept.paymobsolutions.com/api/acceptance/iframes/${IFRAME_ID}?payment_token=${paymentToken}`;

    // store some provider info on our order
    order.paymentProvider = 'paymob';
    order.paymentProviderOrderId = String(paymobOrderId);
    order.paymentRedirectUrl = redirectUrl;
    await order.save();

    res.json({ url: redirectUrl });
  } catch (e) {
    console.error('Paymob create error', e);
    res.status(500).json({ message: 'Paymob error' });
  }
});

// Paymob webhook
router.post('/paymob/webhook', express.json(), async (req, res) => {
  try {
    const body = req.body;
    // Attempt to find our order via merchant_order_id or via order object
    const merchantOrderId = (body && body.obj && body.obj.order && body.obj.order.merchant_order_id) || (body && body.merchant_order_id) || (body && body.order && body.order.merchant_order_id);

    // Paymob sometimes sends nested obj with order
    const paymobOrderId = (body && body.obj && body.obj.order && body.obj.order.id) || (body && body.order && body.order.id) || (body && body.id);

    let order = null;
    if (merchantOrderId) order = await MarketplaceOrder.findById(merchantOrderId);
    if (!order && paymobOrderId) order = await MarketplaceOrder.findOne({ paymentProviderOrderId: String(paymobOrderId) });

    // Determine success
    const success = body && ((body.success === true) || (body.obj && body.obj.success === true));

    if (order) {
      await order.populate('buyer');
      if (success) {
        order.paymentStatus = 'paid';
        order.status = 'accepted';
        await order.save();

        // notify buyer by email
        try {
          const frontend = process.env.FRONTEND_URL || 'http://localhost:5173';
          const orderLink = `${frontend}/orders/${order._id}`;
          const html = `<p>Your payment was received for Order ${order._id}.</p><p>View your order: <a href="${orderLink}">${orderLink}</a></p>`;
          if (order.buyer && order.buyer.email) {
            await sendEmail(order.buyer.email, 'Payment received', html);
          }
        } catch (e) {
          console.error('Failed to send payment received email', e);
        }
      } else {
        order.paymentStatus = 'failed';
        await order.save();
      }
    }

    // respond 200 to acknowledge
    res.json({ received: true });
  } catch (e) {
    console.error('Paymob webhook error', e);
    res.status(500).json({ message: 'Webhook error' });
  }
});

export default router;
