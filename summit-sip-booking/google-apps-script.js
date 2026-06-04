/* ============================================
   Summit & Sip — Google Apps Script
   Handles: Google Sheets + Gemini AI + Email
   
   INSTRUCTIONS:
   1. Open your Google Sheet: https://docs.google.com/spreadsheets/d/1jh_yFm8DWQKCfk64hE8gTqu7PVH4_meIfKOonaYy4KY/edit
   2. Go to Extensions → Apps Script
   3. Delete any existing code in Code.gs
   4. Paste this ENTIRE file content into Code.gs
   5. Click Save (Ctrl+S)
   6. Click Deploy → New Deployment
   7. Select Type: "Web app"
   8. Set "Execute as" → "Me"
   9. Set "Who has access" → "Anyone"
   10. Click Deploy
   11. Authorize the app when prompted
   12. Copy the Web App URL
   13. Paste it into script.js → CONFIG.APPS_SCRIPT_URL
   ============================================ */

// =============================================
// CONFIGURATION
// =============================================
const GEMINI_API_KEY = 'AQ.Ab8RN6JXzC6oLtMS9MWL5z5iwbqdLPdP5qCrsv2eWesKg8KqSw';
const GEMINI_MODEL = 'gemini-flash-lite-latest';
const SPREADSHEET_ID = '1jh_yFm8DWQKCfk64hE8gTqu7PVH4_meIfKOonaYy4KY';
const SHEET_NAME = 'Sheet1';
const SENDER_NAME = 'Summit & Sip';
const CALENDAR_NAME = 'rest'; // Exact name of the secondary calendar to use

// =============================================
// WEB APP ENTRY POINTS
// =============================================

/**
 * Handle GET requests (for testing)
 */
function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({
    status: 'ok',
    message: 'Summit & Sip Booking API is running'
  })).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Handle POST requests from the booking form
 * Supports both JSON body (fetch) and form-encoded data (iframe submission)
 */
function doPost(e) {
  try {
    // Parse incoming data - handle both JSON and form-encoded
    let data;
    
    if (e.parameter && e.parameter.payload) {
      // Form-encoded submission (iframe approach)
      data = JSON.parse(e.parameter.payload);
    } else if (e.postData && e.postData.contents) {
      // Direct JSON submission (fetch approach)
      data = JSON.parse(e.postData.contents);
    } else {
      throw new Error('No data received');
    }
    
    // Check if the booking is scheduled for less than 2 hours from now in IST
    const isImmediate = isLessThanTwoHours(data.bookingDate, data.bookingTime);
    const initialReminderStatus = isImmediate ? 'Sent' : 'Pending';
    
    // Step 1: Write to Google Sheet (including Column H status)
    const sheetResult = writeToSheet(data, initialReminderStatus);
    
    // Step 2: Create Google Calendar Event
    const calendarResult = createCalendarEvent(data);
    
    // Step 3: Generate AI email using Gemini (Confirmation)
    const emailContent = generateEmailWithGemini(data);
    
    // Step 4: Send confirmation email to guest
    const emailResult = sendEmail(data.guestEmail, emailContent.subject, emailContent.body);
    
    // Step 5: If booking is within 2 hours, send the reminder email immediately!
    if (isImmediate) {
      try {
        const reminderContent = generateReminderWithGemini(data);
        sendEmail(data.guestEmail, reminderContent.subject, reminderContent.body);
      } catch (err) {
        Logger.log('Failed to send immediate reminder: ' + err.message);
      }
    }
    
    // Return success response as HTML (works in both iframe and fetch)
    return HtmlService.createHtmlOutput(
      '<html><body><script>window.parent.postMessage({status:"success",bookingRef:"' + 
      (data.bookingRef || '') + '"},"*");</script>' +
      '<p style="font-family:sans-serif;text-align:center;padding:40px;">✅ Booking confirmed! Email sent to ' + 
      (data.guestEmail || '') + '</p></body></html>'
    );
    
  } catch (error) {
    // Return error response
    return HtmlService.createHtmlOutput(
      '<html><body><script>window.parent.postMessage({status:"error",message:"' + 
      (error.message || 'Unknown error').replace(/"/g, '\\"') + '"},"*");</script>' +
      '<p style="font-family:sans-serif;text-align:center;padding:40px;color:red;">❌ Error: ' + 
      (error.message || 'Unknown error') + '</p></body></html>'
    );
  }
}

// =============================================
// GOOGLE SHEETS
// =============================================

/**
 * Write booking data to Google Sheet
 * Sheet columns: Ref | Name | Contact | Email | Booking date | Booking Time | Number of Guests | Reminder Status
 */
function writeToSheet(data, reminderStatus) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SHEET_NAME);
  
  // Append booking data mapped to existing columns, plus H for reminder tracking
  sheet.appendRow([
    data.bookingRef || '',          // A - Ref
    data.guestName || '',           // B - Name
    data.guestPhone || '',          // C - Contact
    data.guestEmail || '',          // D - Email
    data.bookingDate || '',         // E - Booking date
    data.bookingTime || '',         // F - Booking Time
    data.numberOfGuests || '',      // G - Number of Guests
    reminderStatus || 'Pending'     // H - Reminder Status (Pending / Sent)
  ]);
  
  return { row: sheet.getLastRow() };
}

// =============================================
// GEMINI AI EMAIL GENERATION
// =============================================

/**
 * Generate personalized booking confirmation email using Gemini
 */
function generateEmailWithGemini(data) {
  const firstName = data.guestName ? data.guestName.split(' ')[0] : 'Guest';
  
  // Format date nicely
  let formattedDate = data.bookingDate;
  try {
    const d = new Date(data.bookingDate + 'T00:00:00+05:30');
    formattedDate = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  } catch(e) {}
  
  // Format time
  let formattedTime = data.bookingTime || '';
  try {
    const [h, m] = data.bookingTime.split(':');
    const hour = parseInt(h);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const h12 = hour % 12 || 12;
    formattedTime = `${h12}:${m} ${ampm}`;
  } catch(e) {}

  const systemPrompt = `# ROLE
You are a warm hospitality email writer for Summit & Sip, a mountain restaurant in Mussoorie Hills. Write like a gracious host — personal and poetic, never corporate.

# GUEST DATA
Name: ${data.guestName} | Email: ${data.guestEmail} | Phone: ${data.guestPhone}
Guests: ${data.numberOfGuests} | Ref: ${data.bookingRef}
Date: ${formattedDate} | Time: ${formattedTime}
Session: ${data.mealSession} | Venue: ${data.venue}
${data.specialRequests ? 'Special Requests: ' + data.specialRequests : ''}

# STYLE & STRUCTURE TO MATCH EXACTLY
You must structure the HTML output body exactly like this template (using inline CSS, fonts, margins, and colors):

<div style="font-family: 'Georgia', serif; line-height: 1.6; color: #2c3e50;">
  <p>[First Name], [A poetic, single sentence of anticipation tied to the meal session atmosphere and their arrival date].</p>

  <div style="background-color: #f9f7f2; padding: 15px; border-left: 4px solid #8e9eab; margin: 20px 0;">
    <p><strong>Booking Reference:</strong> ${data.bookingRef}<br>
    <strong>Guest Name:</strong> ${data.guestName}<br>
    <strong>Date:</strong> ${formattedDate}<br>
    <strong>Time:</strong> ${formattedTime}<br>
    <strong>Party Size:</strong> ${data.numberOfGuests} Guest${parseInt(data.numberOfGuests) > 1 ? 's' : ''}<br>
    <strong>Venue:</strong> ${data.venue || 'Summit & Sip Main Ridge'}</p>
  </div>

  <p>[A warm, personal note (2 sentences) about the session atmosphere:
    - Breakfast -> crisp air, sunrise, herbed paths
    - Lunch -> canopy light, cedar smoke
    - Dinner -> candlelight, mountain chill, starlit ridge]</p>

  <ul style="list-style-type: none; padding: 0;">
    <li style="margin-bottom: 10px;">✦ Arrive 10 minutes early to toast the final embers of the sunset (or catch the sunrise for breakfast).</li>
    <li style="margin-bottom: 10px;">✦ Bring a warm layer, as the mountain air turns crisp once the light fades (or for morning breeze).</li>
    <li style="margin-bottom: 10px;">✦ Anticipate our [Signature dish for that session], served as the centerpiece of our table.</li>
  </ul>

  <p>[First Name], please do reply to this note if there are specific dietary needs, allergies, or a hidden celebration we should help you honor—it would be our absolute pleasure to make your table feel like home.</p>

  <p style="margin-top: 30px;">Warmly,<br>
  <strong>Harshit Mishra</strong><br>
  Founder &amp; Head Chef<br>
  hey.harshit02@gmail.com | +91 7991542059</p>

  <p style="font-style: italic; font-size: 0.9em; margin-top: 20px;">"[An original poetic quote about mountains and food]"</p>
</div>

# RULES
- Use guest's first name exactly twice in the body (as placed in the template).
- No corporate phrases like "as per", "kindly note", "please find attached".
- Keep the writing natural, atmospheric, and graceful.

# OUTPUT FORMAT — STRICT
Return only this structure, nothing else:

SUBJECT: Warm reservation confirmation for [First Name] on [Date]

BODY:
<email HTML body here>`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  
  const payload = {
    contents: [{
      parts: [{
        text: systemPrompt
      }]
    }],
    generationConfig: {
      temperature: 0.8,
      maxOutputTokens: 1024,
      topP: 0.9
    }
  };
  
  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  
  const response = UrlFetchApp.fetch(url, options);
  const result = JSON.parse(response.getContentText());
  
  if (result.error) {
    throw new Error('Gemini API error: ' + result.error.message);
  }
  
  const generatedText = result.candidates[0].content.parts[0].text;
  
  // Parse SUBJECT and BODY from the response
  return parseEmailContent(generatedText);
}

/**
 * Parse the AI-generated content into subject and body
 */
function parseEmailContent(text) {
  let subject = '';
  let body = '';
  
  // Extract subject
  const subjectMatch = text.match(/SUBJECT:\s*(.+?)(?:\n|$)/i);
  if (subjectMatch) {
    subject = subjectMatch[1].trim();
  }
  
  // Extract body
  const bodyMatch = text.match(/BODY:\s*([\s\S]+)/i);
  if (bodyMatch) {
    body = bodyMatch[1].trim();
  }
  
  // Clean up any markdown code fences
  body = body.replace(/```html\n?/gi, '').replace(/```\n?/g, '').trim();
  
  // If no subject was found, create a fallback
  if (!subject) {
    subject = 'Your Summit & Sip Reservation is Confirmed';
  }
  
  // If body is not HTML, wrap it
  if (!body.includes('<') ) {
    body = '<div style="font-family: Georgia, serif; color: #333; line-height: 1.8;">' + 
           body.replace(/\n/g, '<br>') + '</div>';
  }
  
  return { subject, body };
}

// =============================================
// EMAIL SENDING
// =============================================

/**
 * Send the booking confirmation email
 */
function sendEmail(recipientEmail, subject, htmlBody) {
  try {
    // Wrap the AI-generated body in a beautiful email template
    const fullHtml = buildEmailTemplate(htmlBody);
    
    GmailApp.sendEmail(recipientEmail, subject, '', {
      htmlBody: fullHtml,
      name: SENDER_NAME,
      replyTo: 'hello@summitandsip.in'
    });
    
    // Update the sheet to mark email as sent
    updateEmailStatus(recipientEmail, 'Sent ✓');
    
    return true;
  } catch (error) {
    updateEmailStatus(recipientEmail, 'Failed: ' + error.message);
    throw new Error('Email sending failed: ' + error.message);
  }
}

function buildEmailTemplate(bodyContent) {
  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
  </head>
  <body style="margin: 0; padding: 0; background-color: #faf7f2; font-family: 'Georgia', serif; -webkit-font-smoothing: antialiased;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #faf7f2;">
      <tr>
        <td align="center" style="padding: 40px 20px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #ffffff; border-radius: 8px; border: 1px solid #e6dfd5; overflow: hidden; box-shadow: 0 4px 20px rgba(44,62,40,0.04);">
            
            <!-- Header Banner -->
            <tr>
              <td style="background: linear-gradient(135deg, #7a8c6e 0%, #2c3e28 100%); padding: 32px 40px; text-align: center;">
                <h1 style="margin: 0; color: #faf7f2; font-family: 'Cormorant Garamond', Georgia, serif; font-size: 32px; font-weight: 300; letter-spacing: 1px;">Summit & Sip</h1>
                <p style="margin: 6px 0 0; color: rgba(250,247,242,0.7); font-size: 11px; letter-spacing: 2px; text-transform: uppercase;">Mussoorie Hills · Mountain Dining</p>
              </td>
            </tr>
            
            <!-- Body Content -->
            <tr>
              <td style="padding: 40px 40px 48px;">
                ${bodyContent}
              </td>
            </tr>
            
          </table>
        </td>
      </tr>
    </table>
  </body>
  </html>`;
}

/**
 * Update the email status - logs only since the sheet format doesn't have a status column
 */
function updateEmailStatus(email, status) {
  Logger.log('Email to ' + email + ': ' + status);
}

// =============================================
// GOOGLE CALENDAR INTEGRATION
// =============================================

/**
 * Create a Google Calendar event for the table booking
 */
function createCalendarEvent(data) {
  try {
    // Parse start date and time strictly in IST (+05:30)
    const startDateTime = new Date(`${data.bookingDate}T${data.bookingTime}:00+05:30`);
    
    // Default duration: 1.5 hours (90 minutes)
    const endDateTime = new Date(startDateTime.getTime() + 90 * 60 * 1000);
    
    const eventTitle = `🍽️ Table Booking: ${data.guestName} (${data.numberOfGuests} Guests)`;
    
    const eventDescription = [
      `Booking Reference: ${data.bookingRef}`,
      `Guest Name: ${data.guestName}`,
      `Contact Phone: ${data.guestPhone}`,
      `Email Address: ${data.guestEmail}`,
      `Date & Time: ${data.bookingDate} at ${data.bookingTime}`,
      `Number of Guests: ${data.numberOfGuests}`,
      `Meal Session: ${data.mealSession || 'N/A'}`,
      `Venue Preference: ${data.venue || 'Summit & Sip Main Ridge'}`,
      data.specialRequests ? `Special Requests: ${data.specialRequests}` : ''
    ].filter(Boolean).join('\n');
    
    // Find the custom calendar by name
    let calendar;
    if (CALENDAR_NAME && CALENDAR_NAME.trim() !== '') {
      const calendars = CalendarApp.getCalendarsByName(CALENDAR_NAME);
      if (calendars && calendars.length > 0) {
        calendar = calendars[0];
      } else {
        Logger.log('Calendar "' + CALENDAR_NAME + '" not found. Falling back to default calendar.');
        calendar = CalendarApp.getDefaultCalendar();
      }
    } else {
      calendar = CalendarApp.getDefaultCalendar();
    }
    
    // Create event on the chosen calendar
    const event = calendar.createEvent(eventTitle, startDateTime, endDateTime, {
      description: eventDescription,
      location: 'Summit & Sip, Mussoorie Hills, Uttarakhand'
    });
    
    // Set an automatic email reminder to be sent 2 hours (120 minutes) before the booking
    try {
      event.addEmailReminder(120);
    } catch (e) {
      Logger.log('Failed to add calendar email reminder: ' + e.message);
    }
    
    Logger.log('Calendar event created: ' + event.getId());
    return { eventId: event.getId() };
  } catch (error) {
    Logger.log('Failed to create calendar event: ' + error.message);
    return null; // Return null so it doesn't fail the rest of the booking
  }
}

/**
 * Helper to determine if a booking date and time is less than 2 hours from now in IST
 */
function isLessThanTwoHours(bookingDateStr, bookingTimeStr) {
  try {
    const now = new Date();
    // Parse in IST
    const bookingTime = new Date(`${bookingDateStr}T${bookingTimeStr}:00+05:30`);
    const diffMs = bookingTime.getTime() - now.getTime();
    const diffHours = diffMs / (1000 * 60 * 60);
    // Returns true if event is in the future AND starting in less than 2.1 hours
    return diffHours > 0 && diffHours <= 2.1;
  } catch(e) {
    return false;
  }
}

/**
 * Generate a personalized reminder email using Gemini
 */
function generateReminderWithGemini(data) {
  const firstName = data.guestName ? data.guestName.split(' ')[0] : 'Guest';
  
  // Format date nicely
  let formattedDate = data.bookingDate;
  try {
    const d = new Date(data.bookingDate + 'T00:00:00+05:30');
    formattedDate = d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  } catch(e) {}
  
  const systemPrompt = `# ROLE
You are a warm hospitality email writer for Summit & Sip, a mountain restaurant in Mussoorie Hills. Write a quick, poetic reminder to a guest whose reservation is coming up in a couple of hours. Keep it shorter than the confirmation, focusing on excitement for their imminent arrival.

# GUEST DATA
Name: ${data.guestName} | Guests: ${data.numberOfGuests} | Ref: ${data.bookingRef}
Date: ${formattedDate} | Time: ${data.bookingTime}
Session: ${data.mealSession} | Venue: ${data.venue}

# STYLE & STRUCTURE TO MATCH EXACTLY
You must structure the HTML output body exactly like this template (using inline CSS, fonts, margins, and colors):

<div style="font-family: 'Georgia', serif; line-height: 1.6; color: #2c3e50;">
  <p>${firstName}, the fire is crackling and the kitchen is alive as we prepare for your arrival in just a couple of hours.</p>

  <div style="background-color: #f9f7f2; padding: 15px; border-left: 4px solid #7a8c6e; margin: 20px 0;">
    <p><strong>Reminder for Today:</strong><br>
    <strong>Time:</strong> ${data.bookingTime} (${data.mealSession || 'Reservation'})<br>
    <strong>Guests:</strong> ${data.numberOfGuests} Guest${parseInt(data.numberOfGuests) > 1 ? 's' : ''}<br>
    <strong>Table Reference:</strong> ${data.bookingRef}</p>
  </div>

  <p>[A short, warm paragraph of 2 sentences welcoming them to the ridge for their session (e.g. sunset views for dinner, crisp afternoon air for lunch, or morning light for breakfast).]</p>

  <ul style="list-style-type: none; padding: 0;">
    <li style="margin-bottom: 10px;">✦ A quick reminder to bring a warm layer, as the mountain breeze can be brisk.</li>
    <li style="margin-bottom: 10px;">✦ Please arrive 10 minutes early so we can seat you at your table on time.</li>
  </ul>

  <p>If you need directions or are running slightly late, please reply directly to this mail or call us at +91 7991542059. Travel safely up the ridge, ${firstName}!</p>

  <p style="margin-top: 30px;">Warmly,<br>
  <strong>Harshit Mishra</strong><br>
  Founder &amp; Head Chef</p>
</div>

# RULES
- Use guest's first name exactly twice in the body.
- No corporate jargon. Keep it warm and poetic.

# OUTPUT FORMAT — STRICT
Return only this structure, nothing else:

SUBJECT: Table Reminder: See you soon at the summit, ${firstName}!

BODY:
<email HTML body here>`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  
  const payload = {
    contents: [{
      parts: [{
        text: systemPrompt
      }]
    }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 512,
      topP: 0.9
    }
  };
  
  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  
  const response = UrlFetchApp.fetch(url, options);
  const result = JSON.parse(response.getContentText());
  
  if (result.error) {
    throw new Error('Gemini API error: ' + result.error.message);
  }
  
  const generatedText = result.candidates[0].content.parts[0].text;
  return parseEmailContent(generatedText);
}

/**
 * Core function to check all bookings in the Google Sheet 
 * and send reminder emails for those scheduled in the next 2 hours.
 * Set up this function to run on an hourly trigger in Apps Script.
 */
function checkAndSendReminders() {
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEET_NAME);
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return; // Only headers or empty
    
    // Read sheet data
    // Columns: A: Ref | B: Name | C: Contact | D: Email | E: Booking date | F: Booking Time | G: Number of Guests | H: Reminder Status
    const range = sheet.getRange(2, 1, lastRow - 1, 8);
    const values = range.getValues();
    
    const now = new Date();
    
    for (let i = 0; i < values.length; i++) {
      const row = values[i];
      const ref = row[0];
      const name = row[1];
      const phone = row[2];
      const email = row[3];
      const dateVal = row[4]; // Date object or String
      const timeVal = row[5]; // Date-Time or String
      const guests = row[6];
      const reminderStatus = row[7] || 'Pending';
      
      if (reminderStatus === 'Sent' || !email || !dateVal || !timeVal) {
        continue; // Already sent or missing data
      }
      
      // Parse Date
      let bookingDateStr = '';
      if (dateVal instanceof Date) {
        bookingDateStr = dateVal.getFullYear() + '-' +
          String(dateVal.getMonth()+1).padStart(2,'0') + '-' +
          String(dateVal.getDate()).padStart(2,'0');
      } else {
        bookingDateStr = String(dateVal).split('T')[0];
      }
      
      // Parse Time
      let bookingTimeStr = '';
      if (timeVal instanceof Date) {
        bookingTimeStr = String(timeVal.getHours()).padStart(2,'0') + ':' + 
          String(timeVal.getMinutes()).padStart(2,'0');
      } else {
        const timeMatch = String(timeVal).match(/(\d{2}):(\d{2})/);
        if (timeMatch) {
          bookingTimeStr = timeMatch[0];
        } else {
          continue; // Cannot parse time
        }
      }
      
      // Calculate time difference
      const bookingTime = new Date(`${bookingDateStr}T${bookingTimeStr}:00+05:30`);
      const diffMs = bookingTime.getTime() - now.getTime();
      const diffHours = diffMs / (1000 * 60 * 60);
      
      // Send reminder if booking is in the future and less than 2.2 hours away
      if (diffHours > 0 && diffHours <= 2.2) {
        Logger.log('Sending scheduled reminder to ' + name + ' for booking ' + ref);
        
        // Reconstruct data object for Gemini
        const bookingData = {
          bookingRef: ref,
          guestName: name,
          guestPhone: phone,
          guestEmail: email,
          bookingDate: bookingDateStr,
          bookingTime: bookingTimeStr,
          numberOfGuests: guests,
          mealSession: getMealSessionFromTime(bookingTimeStr),
          venue: 'Main Dining Hall',
          specialRequests: ''
        };
        
        // Send email
        const reminderEmail = generateReminderWithGemini(bookingData);
        sendEmail(email, reminderEmail.subject, reminderEmail.body);
        
        // Update column H (Reminder Status) in the Google Sheet for this row
        // Column H is column 8. Row index is i + 2 (since index is 0-based and starts at row 2)
        sheet.getRange(i + 2, 8).setValue('Sent');
      }
    }
  } catch (error) {
    Logger.log('Error in checkAndSendReminders: ' + error.message);
  }
}

/**
 * Helper to determine meal session based on time string (HH:MM)
 */
function getMealSessionFromTime(timeStr) {
  try {
    const hour = parseInt(timeStr.split(':')[0]);
    if (hour >= 7 && hour < 12) return 'Breakfast';
    if (hour >= 12 && hour < 17) return 'Lunch';
    return 'Dinner';
  } catch(e) {
    return 'Reservation';
  }
}

// =============================================
// TESTING FUNCTION
// =============================================

/**
 * Test the full flow with sample data
 * Run this from Apps Script editor to test
 */
function testFullFlow() {
  const testData = {
    guestName: 'Priya Sharma',
    guestEmail: 'armus851@gmail.com', // Will send test email to your address
    guestPhone: '+91 98765 43210',
    guestAddress: '42, MG Road, Dehradun',
    bookingDate: '2026-06-15',
    bookingTime: '19:30',
    mealSession: 'Dinner',
    numberOfGuests: '4',
    venue: 'Terrace Deck',
    specialRequests: 'Anniversary celebration, window seat preferred',
    bookingRef: 'SS-20260615-AB123',
    timestamp: new Date().toISOString()
  };
  
  // Step 1: Write to sheet
  Logger.log('Writing to sheet...');
  const sheetResult = writeToSheet(testData);
  Logger.log('Sheet result: Row ' + sheetResult.row);
  
  // Step 1.5: Create calendar event
  Logger.log('Creating calendar event...');
  const calendarResult = createCalendarEvent(testData);
  Logger.log('Calendar event result: ' + (calendarResult ? calendarResult.eventId : 'Failed'));
  
  // Step 2: Generate email
  Logger.log('Generating email with Gemini...');
  const emailContent = generateEmailWithGemini(testData);
  Logger.log('Subject: ' + emailContent.subject);
  Logger.log('Body preview: ' + emailContent.body.substring(0, 200));
  
  // Step 3: Send email
  Logger.log('Sending email...');
  const emailResult = sendEmail(testData.guestEmail, emailContent.subject, emailContent.body);
  Logger.log('Email sent: ' + emailResult);
  
  Logger.log('✅ Full flow test complete!');
}
