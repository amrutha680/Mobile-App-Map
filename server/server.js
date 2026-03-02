/**
 * server.js — WITH EXPO PUSH NOTIFICATIONS
 *
 * When dispatcher sends an alert:
 *   1. Stores alert in memory (for polling fallback)
 *   2. Sends Expo Push Notification to all registered devices
 *
 * Install: npm install express cors body-parser uuid node-fetch
 */

const express    = require('express');
const cors       = require('cors');
const bodyParser = require('body-parser');
const { v4: uuidv4 } = require('uuid');

const app  = express();
const PORT = 5000;

app.use(cors());
app.use(bodyParser.json());
app.use(express.static('public'));

// ── In-memory state ───────────────────────────────────────────────────────────
let currentAlert = {
  id: null, status: 'waiting', patientName: '', patientPhone: '',
  address: '', destination: null, notes: '', reason: ''
};

// Registered device push tokens (multiple devices supported)
let pushTokens = new Set();

// ── Register device push token ────────────────────────────────────────────────
app.post('/register-token', (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'No token provided' });

  pushTokens.add(token);
  console.log(`🎫 Token registered: ${token.slice(0, 30)}...`);
  console.log(`📱 Total registered devices: ${pushTokens.size}`);

  res.json({ success: true, devices: pushTokens.size });
});

// ── Send alert (from dispatcher web page) ─────────────────────────────────────
app.post('/send-alert', async (req, res) => {
  const id = uuidv4();

  currentAlert = {
    id,
    status:       'pending',
    patientName:  req.body.patientName  || '',
    patientPhone: req.body.patientPhone || '',
    address:      req.body.address      || '',
    destination:  req.body.destination,
    notes:        req.body.notes        || '',
    reason:       '',
  };

  console.log('🚨 New Alert:', currentAlert);

  // Send push notification to all registered devices
  if (pushTokens.size > 0) {
    await sendPushNotifications(currentAlert);
  } else {
    console.log('⚠️ No push tokens registered — mobile will get alert via polling only');
  }

  res.json({ success: true, id });
});

// ── Send Expo Push Notifications ──────────────────────────────────────────────
async function sendPushNotifications(alert) {
  const messages = [...pushTokens].map(token => ({
    to:       token,
    title:    `🚨 Emergency Alert — ${alert.patientName || 'Patient'}`,
    body:     `📍 ${alert.address || 'Location pending'}\n📝 ${alert.notes || 'No notes'}`,
    data: {
      // ✅ All alert data embedded in notification
      // AlertScreen reads this when notification is tapped
      type:         'ambulance_alert',
      id:           alert.id,
      status:       alert.status,
      patientName:  alert.patientName,
      patientPhone: alert.patientPhone,
      address:      alert.address,
      destination:  alert.destination,
      notes:        alert.notes,
    },
    sound:    'default',
    priority: 'high',
    channelId:'ambulance-alerts',  // matches channel created in notificationService.js
    ttl:      300,                 // expire after 5 mins if not delivered
  }));

  try {
    // Expo Push API — no Firebase setup needed on server side!
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method:  'POST',
      headers: {
        'Accept':       'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });

    const result = await response.json();

    if (result.data) {
      result.data.forEach((item, i) => {
        if (item.status === 'ok') {
          console.log(`✅ Push sent to device ${i + 1}: ${item.id}`);
        } else {
          console.warn(`❌ Push failed for device ${i + 1}:`, item.message);
          // Remove invalid tokens
          if (item.details?.error === 'DeviceNotRegistered') {
            const token = [...pushTokens][i];
            pushTokens.delete(token);
            console.log('🗑️ Removed invalid token');
          }
        }
      });
    }

    console.log(`📤 Push notifications sent to ${messages.length} device(s)`);

  } catch (err) {
    console.error('❌ Push notification failed:', err.message);
    console.log('📡 Mobile will still get alert via polling');
  }
}

// ── Get status (polling fallback) ─────────────────────────────────────────────
app.get('/status', (req, res) => {
  res.json({ alert: currentAlert });
});

// ── Accept ────────────────────────────────────────────────────────────────────
app.post('/accept', (req, res) => {
  currentAlert.status = 'accepted';
  console.log('✅ Alert accepted by ambulance');
  res.json({ success: true });
});

// ── Reject ────────────────────────────────────────────────────────────────────
app.post('/reject', (req, res) => {
  currentAlert.status = 'rejected';
  currentAlert.reason = req.body.reason || 'manual';
  console.log('❌ Alert rejected:', currentAlert.reason);
  res.json({ success: true });
});

// ── Start server ──────────────────────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚑 Ambulance server running on http://0.0.0.0:${PORT}`);
  console.log(`📱 Waiting for devices to register push tokens...`);
  console.log(`🌐 Push via: https://exp.host/--/api/v2/push/send`);
});