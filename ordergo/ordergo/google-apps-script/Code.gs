// Deploy at https://script.google.com while signed into ordergointernationalexpress@gmail.com
// Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone
// Paste the Web App URL into Railway Variables as GMAIL_WEBHOOK_URL

function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  var payload = {
    to: data.to,
    subject: data.subject,
    body: data.text || data.subject,
    htmlBody: data.html,
    name: data.fromName || "OrderGO Int'l Express"
  };
  if (data.replyTo) {
    payload.replyTo = data.replyTo;
  }
  MailApp.sendEmail(payload);
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
