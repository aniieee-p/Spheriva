
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

const SOSAlert = require('../models/SOSAlert.model');
const SafetySession = require('../models/SafetySession.model');
const TrustedContact = require('../models/TrustedContact.model');

const handleError = (res, error) => {
  if (error.name === 'ValidationError') {
    return res.status(400).json({
      success: false,
      message: Object.values(error.errors)
        .map(e => e.message).join(', ')
    });
  }

  if (error.code === 11000) {
    return res.status(409).json({
      success: false,
      message: 'An active SOS alert already exists'
    });
  }

  console.error(error);

  return res.status(500).json({
    success: false,
    message: 'Server error while processing SOS alert'
  });
};

// POST /api/sos
const createSOS = async (req, res) => {
  try {
    const session = await SafetySession.findOne({
      user: req.user._id,
      status: 'active'
    });

    if (!session) {
      return res.status(409).json({
        success: false,
        message: 'Start a safety session before creating an SOS alert'
      });
    }

    const existingAlert = await SOSAlert.findOne({
      user: req.user._id,
      isOpen: true
    });

    if (existingAlert) {
      return res.status(409).json({
        success: false,
        message: 'An active SOS alert already exists',
        data: { alert: existingAlert }
      });
    }

    // Use the most recently saved session location.
    // If no location is available, require an explicit valid location.
    let location = session.latestLocation;

    if (!location) {
      const { latitude, longitude } = req.body || {};

      if (
        typeof latitude !== 'number' ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        typeof longitude !== 'number' ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180
      ) {
        return res.status(400).json({
          success: false,
          message: 'A valid emergency location is required'
        });
      }

      location = {
        latitude,
        longitude,
        timestamp: new Date()
      };
    }

    const contacts = await TrustedContact.find({
      user: req.user._id
    }).select('_id');

    const alert = await SOSAlert.create({
      user: req.user._id,
      session: session._id,
      location: {
        latitude: location.latitude,
        longitude: location.longitude,
        timestamp: location.timestamp
      },
      acknowledgements: contacts.map(contact => ({
        contact: contact._id,
        status: 'pending'
      }))
    });

    await SafetySession.updateOne(
      { _id: session._id },
      {
        $addToSet: {
          sosAlerts: alert._id
        }
      }
    );

    return res.status(201).json({
      success: true,
      message: 'SOS alert created successfully',
      data: { alert }
    });

  } catch (error) {
    return handleError(res, error);
  }
};

// GET /api/sos/active
const getActiveSOS = async (req, res) => {
  try {
    const alerts = await SOSAlert.find({
      user: req.user._id,
      isOpen: true
    })
      .populate('session')
      .populate('acknowledgements.contact', 'name phoneNumber relationship')
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: alerts.length,
      data: { alerts }
    });

  } catch (error) {
    return handleError(res, error);
  }
};

// GET /api/sos/:id
const getSOSById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({
        success: false,
        message: 'SOS alert not found'
      });
    }

    const alert = await SOSAlert.findOne({
      _id: req.params.id,
      user: req.user._id
    })
      .populate('session')
      .populate('acknowledgements.contact', 'name relationship');

    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'SOS alert not found'
      });
    }

    return res.status(200).json({
      success: true,
      data: { alert }
    });

  } catch (error) {
    return handleError(res, error);
  }
};

// PATCH /api/sos/:id/status
const updateSOSStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!['resolved', 'cancelled'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be resolved or cancelled'
      });
    }

    const alert = await SOSAlert.findOneAndUpdate(
      {
        _id: req.params.id,
        user: req.user._id,
        isOpen: true
      },
      {
        $set: {
          status,
          isOpen: false,
          resolvedAt: status === 'resolved' ? new Date() : null,
          cancelledAt: status === 'cancelled' ? new Date() : null
        }
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'Open SOS alert not found'
      });
    }

    return res.status(200).json({
      success: true,
      message: `SOS alert ${status} successfully`,
      data: { alert }
    });

  } catch (error) {
    return handleError(res, error);
  }
};

// POST /api/sos/:id/acknowledge
// A trusted contact must present a signed acknowledgement token.
// The token must be delivered to that contact through a trusted
// notification/verification service.
const acknowledgeSOS = async (req, res) => {
  try {
    const { token } = req.body || {};

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'Acknowledgement token is required'
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: 'Acknowledgement verification is not configured'
      });
    }

    let decoded;

    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired acknowledgement token'
      });
    }

    if (
      decoded.purpose !== 'sos_acknowledgement' ||
      decoded.alertId !== req.params.id ||
      !mongoose.Types.ObjectId.isValid(decoded.contactId)
    ) {
      return res.status(401).json({
        success: false,
        message: 'Invalid acknowledgement credentials'
      });
    }

    const alert = await SOSAlert.findOne({
      _id: req.params.id,
      isOpen: true,
      'acknowledgements.contact': decoded.contactId
    });

    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'Open SOS alert or assigned contact not found'
      });
    }

    const acknowledgement = alert.acknowledgements.find(
      item => item.contact.toString() === decoded.contactId
    );

    if (acknowledgement.status === 'acknowledged') {
      return res.status(200).json({
        success: true,
        message: 'Contact has already acknowledged this alert',
        data: { alert }
      });
    }

    acknowledgement.status = 'acknowledged';
    acknowledgement.acknowledgedAt = new Date();

    alert.status = 'acknowledged';

    await alert.save();

    await SafetySession.updateOne(
      { _id: alert.session },
      {
        $set: {
          contactAcknowledged: true,
          acknowledgedAt: new Date()
        }
      }
    );

    return res.status(200).json({
      success: true,
      message: 'SOS alert acknowledged successfully',
      data: { alert }
    });

  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  createSOS,
  getActiveSOS,
  getSOSById,
  updateSOSStatus,
  acknowledgeSOS
};
