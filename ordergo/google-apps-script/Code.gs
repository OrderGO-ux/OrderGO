// Deploy at https://script.google.com while signed into ordergointernationalexpress@gmail.com
// Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone
// Paste the Web App URL into Railway Variables as GMAIL_WEBHOOK_URL

function doPost(e) {
  var data = JSON.parse(e.postData.contents);
  MailApp.sendEmail({
    to: data.to,
    subject: data.subject,
    htmlBody: data.html,
    name: "OrderGO Int'l Express",
    replyTo: data.replyTo || "customersupportordergo@gmail.com"
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
