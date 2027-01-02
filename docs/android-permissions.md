# Android permissions for the store

The manifest is the complete list. The optional `ACCESS_NOTIFICATION_POLICY` special access is requested only when Do Not Disturb is chosen; it lets Shelfworn manage its own automatic rule, and no notification content is read or sent. `RECEIVE_BOOT_COMPLETED` lets the app clear that rule after a restart; it is granted by Android without a question.
