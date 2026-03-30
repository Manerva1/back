import express from 'express';
import mongoose from 'mongoose';
import ProductVariant from '../models/ProductVariant.js';
import StockReservation from '../models/StockReservation.js';
import MarketplaceOrder from '../models/MarketplaceOrder.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Helper: default reservation TTL (milliseconds)
const RESERVATION_TTL_MS = (process.env.RESERVATION_TTL_MINUTES ? Number(process.env.RESERVATION_TTL_MINUTES) : 15) * 60 * 1000;

// POST /reserve-stock
// Body: { orderId, productId, variantId, quantity }
// Attempts to reserve `quantity` units of the variant. Returns reservation record on success.
router.post('/reserve-stock', protect, async (req, res) => {
  const { orderId, productId, variantId, quantity } = req.body;
  if (!orderId || !productId || !variantId || !quantity) return res.status(400).json({ message: 'orderId, productId, variantId and quantity are required' });
  const qty = Number(quantity);
  if (isNaN(qty) || qty <= 0) return res.status(400).json({ message: 'quantity must be a positive number' });

  // Use transaction if available (recommended in production with replica set)
  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    // Atomic check-and-increment: only increment stock_reserved if enough available
    // Using $expr to check stock_total - stock_reserved >= qty
    const updated = await ProductVariant.findOneAndUpdate(
      { _id: variantId, product: productId, $expr: { $gte: [{ $subtract: ['$stock_total', '$stock_reserved'] }, qty] } },
      { $inc: { stock_reserved: qty } },
      { new: true, session }
    );

    if (!updated) {
      await session.abortTransaction();
      return res.status(409).json({ message: 'Insufficient stock for this variant' });
    }

    // create reservation
    const expiresAt = new Date(Date.now() + RESERVATION_TTL_MS);
    const reservation = await StockReservation.create([{
      orderId,
      productId,
      variantId,
      quantity: qty,
      status: 'reserved',
      expiresAt,
    }], { session });

    await session.commitTransaction();
    session.endSession();

    return res.json({ message: 'Reserved', reservation: reservation[0], variant: updated });
  } catch (err) {
    await session.abortTransaction().catch(()=>{});
    session.endSession();
    console.error('Reserve stock error', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

// POST /confirm-stock
// Body: { reservationId } OR { orderId }
// Mark reservation(s) as confirmed after successful payment and decrement stock_total accordingly.
router.post('/confirm-stock', async (req, res) => {
  const { reservationId, orderId } = req.body;
  if (!reservationId && !orderId) return res.status(400).json({ message: 'reservationId or orderId is required' });

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const filter = reservationId ? { _id: reservationId, status: 'reserved' } : { orderId, status: 'reserved' };
    const reservations = await StockReservation.find(filter).session(session);
    if (!reservations || reservations.length === 0) {
      await session.abortTransaction();
      return res.status(404).json({ message: 'No active reservations found to confirm' });
    }

    // For each reservation: decrement stock_total and stock_reserved atomically
    for (const r of reservations) {
      const qty = r.quantity;
      // decrement stock_total by qty and decrement stock_reserved by qty
      const updated = await ProductVariant.findOneAndUpdate(
        { _id: r.variantId },
        { $inc: { stock_total: -qty, stock_reserved: -qty } },
        { new: true, session }
      );
      if (!updated) {
        throw new Error('Variant not found while confirming reservation ' + String(r._id));
      }
      r.status = 'confirmed';
      await r.save({ session });
    }

    // Optionally update order status
    if (orderId) {
      await MarketplaceOrder.findByIdAndUpdate(orderId, { status: 'accepted' }, { session });
    } else if (reservationId) {
      const r0 = reservations[0];
      await MarketplaceOrder.findByIdAndUpdate(r0.orderId, { status: 'accepted' }, { session });
    }

    await session.commitTransaction();
    session.endSession();
    return res.json({ message: 'Confirmed', count: reservations.length });
  } catch (err) {
    await session.abortTransaction().catch(()=>{});
    session.endSession();
    console.error('Confirm stock error', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

// POST /release-stock
// Body: { reservationId } OR { orderId }
// Release reserved stock back to available pool
router.post('/release-stock', protect, async (req, res) => {
  const { reservationId, orderId } = req.body;
  if (!reservationId && !orderId) return res.status(400).json({ message: 'reservationId or orderId is required' });

  const session = await mongoose.startSession();
  try {
    session.startTransaction();

    const filter = reservationId ? { _id: reservationId, status: 'reserved' } : { orderId, status: 'reserved' };
    const reservations = await StockReservation.find(filter).session(session);
    if (!reservations || reservations.length === 0) {
      await session.abortTransaction();
      return res.status(404).json({ message: 'No active reservations found to release' });
    }

    for (const r of reservations) {
      const qty = r.quantity;
      const updated = await ProductVariant.findOneAndUpdate(
        { _id: r.variantId },
        { $inc: { stock_reserved: -qty } },
        { new: true, session }
      );
      if (!updated) throw new Error('Variant not found while releasing reservation ' + String(r._id));
      r.status = 'released';
      await r.save({ session });
    }

    await session.commitTransaction();
    session.endSession();
    return res.json({ message: 'Released', count: reservations.length });
  } catch (err) {
    await session.abortTransaction().catch(()=>{});
    session.endSession();
    console.error('Release stock error', err);
    return res.status(500).json({ message: 'Server error' });
  }
});

export default router;
