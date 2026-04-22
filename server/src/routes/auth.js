'use strict';

const express        = require('express');
const router         = express.Router();
const AuthCtrl       = require('../controllers/AuthController');
const { authenticate } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');
const rateLimiter    = require('../middleware/rateLimiter');

router.post('/register', rateLimiter({ maxRequests: 10 }), validate(schemas.register), AuthCtrl.register);
router.post('/login',    rateLimiter({ maxRequests: 10 }), validate(schemas.login),    AuthCtrl.login);
router.get('/me',        authenticate(), AuthCtrl.me);

module.exports = router;
