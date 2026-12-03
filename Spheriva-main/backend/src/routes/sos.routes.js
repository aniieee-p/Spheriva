const express = require('express');

const {
  createSOS,
  getActiveSOS,
  getSOSById,
  updateSOSStatus,
  acknowledgeSOS
} = require('../controllers/sos.controller');

const { protect } = require('../middleware/auth.middleware');

const router = express.Router();

// SOS creation and management require user authentication
router.post('/', protect, createSOS);
router.get('/active', protect, getActiveSOS);
router.get('/:id', protect, getSOSById);
router.patch('/:id/status', protect, updateSOSStatus);

// Acknowledgement uses its own signed contact token.
// It must not use the SOS creator's authentication as proof
// of trusted-contact identity.
router.post('/:id/acknowledge', acknowledgeSOS);

module.exports = router;
