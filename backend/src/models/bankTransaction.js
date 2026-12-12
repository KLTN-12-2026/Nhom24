import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// Nhật ký biến động số dư do nhà cung cấp báo về, dùng để chống cộng đôi và đối soát tay.
// `content` là nội dung chuyển khoản, có thể chứa tên người chuyển: chỉ dùng nội bộ, không trả qua API.
const bankTransactionSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true }, // sepay | simulate
    providerTxnId: { type: String, required: true },
    amount: { type: Number, required: true },
    content: String,
    direction: { type: String, enum: ['in', 'out'], required: true },
    paidAt: Date,
    orderId: { type: ObjectId, ref: 'WalletOrder' },
    outcome: {
      type: String,
      required: true,
      enum: ['credited', 'not_incoming', 'wrong_account', 'no_order', 'amount_short', 'order_expired', 'order_closed'],
    },
    excessVnd: Number, // chuyển thừa so với giá gói: hoàn tay
  },
  { timestamps: true, collection: 'bankTransactions' },
);

// Mỗi giao dịch của nhà cung cấp chỉ được xử lý một lần
bankTransactionSchema.index({ provider: 1, providerTxnId: 1 }, { unique: true });
bankTransactionSchema.index({ outcome: 1, createdAt: -1 });

export const BankTransaction = mongoose.models.BankTransaction || mongoose.model('BankTransaction', bankTransactionSchema);
