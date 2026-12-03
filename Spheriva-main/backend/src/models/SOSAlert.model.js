const mongoose = require('mongoose');

const locationSchema = new mongoose.Schema({
  latitude: {
    type: Number,
    required: true,
    min: -90,
    max: 90
  },
  longitude: {
    type: Number,
    required: true,
    min: -180,
    max: 180
  },
  timestamp: {
    type: Date,
    default: Date.now
  }
}, { _id: false });

const acknowledgementSchema = new mongoose.Schema({
  contact: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TrustedContact',
    required: true
  },

  status: {
    type: String,
    enum: ['pending', 'acknowledged'],
    default: 'pending'
  },

  acknowledgedAt: {
    type: Date,
    default: null
  }
});

const sosAlertSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },

  session: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SafetySession',
    required: true
  },

  location: {
    type: locationSchema,
    required: true
  },

  status: {
    type: String,
    enum: ['active', 'acknowledged', 'resolved', 'cancelled'],
    default: 'active'
  },

  isOpen: {
    type: Boolean,
    default: true
  },

  acknowledgements: {
    type: [acknowledgementSchema],
    default: []
  },

  resolvedAt: {
    type: Date,
    default: null
  },

  cancelledAt: {
    type: Date,
    default: null
  }

}, {
  timestamps: true
});

// Only one open SOS alert per user
sosAlertSchema.index(
  { user: 1 },
  {
    unique: true,
    name: 'one_open_sos_per_user',
    partialFilterExpression: { isOpen: true }
  }
);

module.exports = mongoose.model('SOSAlert', sosAlertSchema);