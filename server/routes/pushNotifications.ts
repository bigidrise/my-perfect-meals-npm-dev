import { Router } from 'express';
import { PushNotificationService } from '../services/pushNotificationService';
import { requireAuth, AuthenticatedRequest } from '../middleware/requireAuth';

import { claimPushSubscription, confirmPushDevice, isPushSubscription, releasePushEndpoint, removePushDevice } from '../services/pushSubscriptions';

import { developmentTestOnly } from '../middleware/developmentTestOnly';

const router = Router();

router.get('/vapid-key', (req, res) => {
  res.json({ publicKey: PushNotificationService.getVapidPublicKey() });
});

router.post('/subscribe', requireAuth, async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    const { subscription } = req.body;

    if (!subscription) {
      return res.status(400).json({
        error: 'subscription is required'
      });
    }

    if (!isPushSubscription(subscription)) {
      return res.status(400).json({ error: 'A valid subscription is required' });
    }

    await claimPushSubscription(authUser.id, subscription);
    res.json({ success: true, message: 'Subscribed to push notifications' });
  } catch (error: any) {
    console.error('Push subscription error:', error.message);
    res.status(500).json({ error: 'Failed to subscribe' });
  }
});

router.post('/unsubscribe', requireAuth, async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    const endpoint = req.body?.endpoint;
    if (typeof endpoint === 'string' && endpoint) {
      await removePushDevice(authUser.id, endpoint);
    } else {
      const result = await PushNotificationService.unsubscribe(authUser.id);
      if (!result.success) throw new Error(result.error);
    }
    res.json({ success: true, message: 'Unsubscribed from push notifications' });
  } catch (error: any) {
    console.error('Push unsubscribe error:', error.message);
    res.status(500).json({ error: 'Failed to unsubscribe' });
  }
});

/**
 * No sign-in: this runs at logout and after a session has expired. The push
 * address is a secret known only to that browser and this server, and the only
 * possible effect is that the device stops receiving notifications.
 */
router.post('/release', async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    if (!isPushSubscription({ endpoint })) return res.status(400).json({ error: 'endpoint is required' });
    await releasePushEndpoint(endpoint);
    res.json({ success: true });
  } catch (error: any) {
    console.error('Push release error:', error.message);
    res.status(500).json({ error: 'Failed to release device' });
  }
});

/** Lets a browser check that its existing subscription belongs to this account. */
router.post('/verify', requireAuth, async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    const endpoint = req.body?.endpoint;
    if (!isPushSubscription({ endpoint })) return res.status(400).json({ error: 'endpoint is required' });
    res.json({ owned: await confirmPushDevice(authUser.id, endpoint) });
  } catch (error: any) {
    console.error('Push verify error:', error.message);
    res.status(500).json({ error: 'Failed to verify device' });
  }
});

router.post('/test', ...developmentTestOnly, async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    const { title, body } = req.body;

    const result = await PushNotificationService.sendNotification(authUser.id, {
      title: title || 'Test Notification',
      body: body || 'This is a test notification from My Perfect Meals!',
      icon: '/notification-icon.png',
      tag: 'test-notification',
      url: '/dashboard'
    });

    if (result.success) {
      res.json({ success: true, message: 'Test notification sent' });
    } else {
      res.status(500).json({ error: result.error });
    }
  } catch (error: any) {
    console.error('Send test notification error:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/meal-reminder', requireAuth, async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    const { mealType, time } = req.body;

    if (!mealType || !time) {
      return res.status(400).json({
        error: 'mealType and time are required'
      });
    }

    const result = await PushNotificationService.sendMealReminder(authUser.id, mealType, time);

    if (result.success) {
      res.json({ success: true, message: 'Meal reminder sent' });
    } else {
      res.status(500).json({ error: result.error });
    }
  } catch (error: any) {
    console.error('Send meal reminder error:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
