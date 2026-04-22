'use strict';

const express = require('express');
const router  = express.Router();
const AppCtrl = require('../controllers/ApplicationController');
const { validate, schemas } = require('../middleware/validate');

router.get('/:id/status',       AppCtrl.getStatus);
router.get('/:id/events',       AppCtrl.getEvents);
router.post('/:id/acknowledge', AppCtrl.acknowledge);
router.post('/:id/exit',        validate(schemas.exit), AppCtrl.exit);

module.exports = router;
