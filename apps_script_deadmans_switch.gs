// Optional 15-minute Dead-Man's Switch for Google Sheets (Extensions -> Apps Script)
// Add a time-driven trigger for checkCompanionHeartbeat() every 15 minutes.
function checkCompanionHeartbeat() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Live Desktop Diagnostics');
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 6) return;

  const tsRaw = String(sheet.getRange(lastRow, 2).getValue() || '').replace(' UTC', 'Z').replace(' ', 'T');
  const lastTime = new Date(tsRaw);
  if (isNaN(lastTime.getTime())) return;

  const ageMinutes = (Date.now() - lastTime.getTime()) / 60000;
  const props = PropertiesService.getScriptProperties();
  const alreadyAlerted = props.getProperty('DEADMAN_ALERTED') === 'true';

  if (ageMinutes > 20 && !alreadyAlerted) {
    const botToken = '9196324616:AAG1BmKMybUXChnomzznhQqf4fO7XfmBBM4';
    const chatId = '5839790443';
    const text = '🚨 <b>MW Companion Dead-Man\'s Switch</b>\nNo diagnostic logs received in ' + Math.round(ageMinutes) + ' minutes (last log: ' + tsRaw + ').';
    UrlFetchApp.fetch('https://api.telegram.org/bot' + botToken + '/sendMessage', {
      method: 'post',
      payload: { chat_id: chatId, text: text, parse_mode: 'HTML' }
    });
    props.setProperty('DEADMAN_ALERTED', 'true');
  } else if (ageMinutes <= 20 && alreadyAlerted) {
    props.setProperty('DEADMAN_ALERTED', 'false');
  }
}
