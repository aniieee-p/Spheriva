const mongoose = require('mongoose');
const SafetySession = require('../models/SafetySession.model');

const handleError = (res, error, fallback) => {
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
      message: 'An active safety session already exists'
    });
  }

  if (error.name === 'CastError') {
    return res.status(404).json({
      success: false,
      message: 'Safety session not found'
    });
  }

  console.error(error);

  return res.status(500).json({
    success: false,
    message: fallback
  });
};

const validId = (id) => mongoose.Types.ObjectId.isValid(id);

const createSession = async (req, res) => {
  try {
    const session = await SafetySession.create({
      user: req.user._id
    });

    return res.status(201).json({
      success: true,
      message: 'Safety session started successfully',
      data: { session }
    });
  } catch (error) {
    return handleError(res, error, 'Unable to start safety session');
  }
};

const getActiveSession = async (req, res) => {
  try {
    const session = await SafetySession.findOne({
      user: req.user._id,
      status: 'active'
    });

    return res.status(200).json({
      success: true,
      data: { session }
    });
  } catch (error) {
    return handleError(res, error, 'Unable to retrieve session');
  }
};

const updateLocation = async (req, res) => {
  const { id } = req.params;
  const { latitude, longitude } = req.body || {};

  if (!validId(id)) {
    return res.status(404).json({
      success: false,
      message: 'Safety session not found'
    });
  }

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
      message: 'Invalid latitude or longitude'
    });
  }

  try {
    const session = await SafetySession.findOneAndUpdate(
      {
        _id: id,
        user: req.user._id,
        status: 'active'
      },
      {
        $set: {
          latestLocation: {
            latitude,
            longitude,
            timestamp: new Date()
          }
        }
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!session) {
      const existing = await SafetySession.findOne({
        _id: id,
        user: req.user._id
      });

      return res.status(existing ? 409 : 404).json({
        success: false,
        message: existing
          ? 'Safety session has ended'
          : 'Safety session not found'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Location updated successfully',
      data: { session }
    });

  } catch (error) {
    return handleError(res, error, 'Unable to update location');
  }
};

const endSession = async (req, res) => {
  const { id } = req.params;

  if (!validId(id)) {
    return res.status(404).json({
      success: false,
      message: 'Safety session not found'
    });
  }

  try {
    const session = await SafetySession.findOneAndUpdate(
      {
        _id: id,
        user: req.user._id,
        status: 'active'
      },
      {
        $set: {
          status: 'ended',
          endedAt: new Date()
        }
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!session) {
      const existing = await SafetySession.findOne({
        _id: id,
        user: req.user._id
      });

      return res.status(existing ? 409 : 404).json({
        success: false,
        message: existing
          ? 'Safety session has already ended'
          : 'Safety session not found'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Safety session ended successfully',
      data: { session }
    });

  } catch (error) {
    return handleError(res, error, 'Unable to end session');
  }
};

module.exports = {
  createSession,
  getActiveSession,
  updateLocation,
  endSession
};
