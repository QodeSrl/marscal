/** Settings: the profile page (public profile, preferences, sign in) and its live preview. */
export default {
  "settings.section.public": "Public profile",
  "settings.section.publicHint": "Guests see this on your booking pages.",
  "settings.section.preferences": "Preferences",
  "settings.section.preferencesHint":
    "Only you see these. They set how dates and times appear to you.",
  "settings.section.signIn": "Sign in",
  "settings.section.signInHint": "Your sign in address.",

  "settings.photo.title": "Profile photo",
  "settings.photo.hint": "Guests and colleagues see it next to your name.",
  "settings.photo.hintNone": "Guests see your initials until you add a photo.",
  "settings.photo.upload": "Upload photo",
  "settings.photo.adjust": "Adjust your photo",
  "settings.photo.adjustHint": "Drag the photo and zoom until your face fills the circle.",
  "settings.photo.move": "Move the photo with the arrow keys",
  "settings.photo.zoom": "Zoom",
  "settings.photo.save": "Save photo",
  "settings.photo.saved": "Photo saved.",
  "settings.photo.removed": "Photo removed.",

  "settings.field.name": "Full name",
  "settings.field.nameHint": "As guests see it on invites.",
  "settings.field.nameRequired": "Enter your name.",
  "settings.field.emailHint": "Managed by your identity provider.",
  "settings.field.emailHintCode": "You sign in with a code sent to this address.",
  "settings.field.emailLocked": "It can't be changed here.",
  "settings.field.username": "Username",
  "settings.field.usernameValid": "Valid format",
  "settings.field.usernameInvalid":
    "2 to 39 characters: lowercase letters, numbers and hyphens, starting with a letter or number.",
  "settings.field.usernameChange":
    "Changing your username changes the address of your public page and of all your booking links. Links already shared stop working.",
  "settings.field.usernameChangeShort": "Links shared to {url} stop working.",
  "settings.field.bio": "Bio",
  "settings.field.bioHint": "Shown on your public page, under your name.",
  "settings.field.bioPlaceholder": "A sentence about you and the meetings people can book.",
  "settings.field.timezoneHint": "Used for your availability and to show times in the app.",
  "settings.field.timeFormat": "Time format",
  "settings.timeFormat.12": "12 hour",
  "settings.timeFormat.24": "24 hour",
  "settings.timeFormat.example": "Now it is {time}",
  "settings.securityLink": "Security settings",

  "settings.saved": "Profile saved",
  "settings.capsule.invalid": "Fix the highlighted fields to save",
  "settings.capsule.failed": "Not saved",
  "settings.error.usernameTaken": "This username is already taken. Try another one.",
  "settings.error.usernameReserved": "This username is reserved. Try another one.",
  "settings.error.timezone": "Pick a valid time zone.",

  "settings.preview.title": "Public page",
  "settings.preview.hint": "Live preview, updates as you type.",
  "settings.preview.unsaved": "Not saved yet",
  "settings.preview.invalid": "Invalid address",
  "settings.preview.noBio": "Add a bio so guests know what to expect.",
  "settings.preview.noName": "Your name",
  "settings.preview.noEvents": "No public event types yet. Guests see an empty page.",
  "settings.preview.eventsError": "Could not load your event types.",
  "settings.preview.more_one": "{count} more event type",
  "settings.preview.more_other": "{count} more event types",
  "settings.preview.copy": "Copy the public page link",
  "settings.preview.open": "Open the public page",

  "settings.instanceAdmin": "Instance administrator",
  "settings.instanceAdminHint": "You can manage users and settings for this Marscal instance.",
  "settings.access.title": "Your access",
  "settings.groups.title": "Identity provider groups",
  "settings.groups.description": "Synced at every sign in. They can grant team memberships.",
  "settings.groups.empty": "Your identity provider did not send any groups.",

  "settings.delete.title": "Delete account",
  "settings.delete.hint": "Ask to delete your account and its data.",
  "settings.delete.whatCloud":
    "We delete your account within 30 days and write to you when it is done. Bookings of an organisation stay with it. Cancel an open Team subscription in Billing first.",
  "settings.delete.what":
    "The administrators of this Marscal get your request and complete it. Bookings of an organisation stay with it.",
  "settings.delete.action": "Delete my account",
  "settings.delete.confirmTitle": "Delete your account?",
  "settings.delete.confirmCloud":
    "Within 30 days we delete your account, your booking page and your bookings. Until then everything works and you can change your mind here. After that nothing can be restored.",
  "settings.delete.confirm":
    "The administrators of this Marscal get your request. Until they complete it everything works and you can change your mind here.",
  "settings.delete.confirmLabel": "Ask to delete it",
  "settings.delete.asked": "Request sent. Check your email",
  "settings.delete.pendingCloud":
    "You asked to delete your account on {date}. We complete it within 30 days. Until then you can use it as before.",
  "settings.delete.pending":
    "You asked to delete your account on {date}. Until an administrator completes it you can use it as before.",
  "settings.delete.keep": "Keep my account",
  "settings.delete.kept": "Your account stays",
} as const;
