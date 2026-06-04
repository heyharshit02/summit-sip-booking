/* ============================================
   Summit & Sip — Guest Booking System
   Frontend Logic
   ============================================ */

// =============================================
// CONFIGURATION
// =============================================
const CONFIG = {
    APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwJvEJt-UiN6y15Pu0Id0YfLjPvAOiX3ojiN3H0c0lk6hnG31U7l_kF7S4CRJzOABAXyw/exec'
};

// =============================================
// PARTICLES ANIMATION
// =============================================
function initParticles() {
    const container = document.getElementById('particles');
    const count = 25;

    for (let i = 0; i < count; i++) {
        const particle = document.createElement('div');
        particle.classList.add('particle');
        particle.style.left = Math.random() * 100 + '%';
        particle.style.animationDuration = (8 + Math.random() * 15) + 's';
        particle.style.animationDelay = (Math.random() * 10) + 's';
        particle.style.width = (1 + Math.random() * 2) + 'px';
        particle.style.height = particle.style.width;
        container.appendChild(particle);
    }
}

// =============================================
// FORM VALIDATION
// =============================================
function validateField(field) {
    let isValid = true;

    if (field.hasAttribute('required') && !field.value.trim()) {
        isValid = false;
    }

    if (field.type === 'email' && field.value.trim()) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        isValid = emailRegex.test(field.value.trim());
    }

    if (field.type === 'tel' && field.value.trim()) {
        const phoneRegex = /^[\+]?[\d\s\-\(\)]{7,15}$/;
        isValid = phoneRegex.test(field.value.trim());
    }

    if (field.type === 'number' && field.value) {
        const num = parseInt(field.value);
        isValid = num >= 1 && num <= 20;
    }

    field.classList.remove('valid', 'invalid');
    if (field.value.trim()) {
        field.classList.add(isValid ? 'valid' : 'invalid');
    }

    return isValid;
}

function validateForm(form) {
    const fields = form.querySelectorAll('input, select, textarea');
    let allValid = true;

    fields.forEach(field => {
        if (field.hasAttribute('required') || field.value.trim()) {
            if (!validateField(field)) {
                allValid = false;
            }
        }
    });

    return allValid;
}

// =============================================
// TOAST NOTIFICATIONS
// =============================================
let toastEl = null;

function showToast(step, message) {
    if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.className = 'toast';
        toastEl.innerHTML = `
            <div class="toast-spinner"></div>
            <div class="toast-text">
                <span class="toast-step"></span>
                <span class="toast-message"></span>
            </div>
        `;
        document.body.appendChild(toastEl);
    }

    toastEl.querySelector('.toast-step').textContent = step;
    toastEl.querySelector('.toast-message').textContent = message;

    requestAnimationFrame(() => {
        toastEl.classList.add('active');
    });
}

function hideToast() {
    if (toastEl) {
        toastEl.classList.remove('active');
    }
}

// =============================================
// MODAL MANAGEMENT
// =============================================
function showSuccessModal(data) {
    const modal = document.getElementById('successModal');
    const details = document.getElementById('modalDetails');

    details.innerHTML = `
        <div class="detail-row">
            <span class="detail-label">Guest</span>
            <span class="detail-value">${escapeHtml(data.guestName)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Email</span>
            <span class="detail-value">${escapeHtml(data.guestEmail)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Date</span>
            <span class="detail-value">${formatDate(data.bookingDate)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Session</span>
            <span class="detail-value">${escapeHtml(data.mealSession)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Guests</span>
            <span class="detail-value">${escapeHtml(data.numberOfGuests)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Ref #</span>
            <span class="detail-value" style="color: var(--accent-gold); font-family: var(--font-mono);">${escapeHtml(data.bookingRef || 'N/A')}</span>
        </div>
    `;

    modal.classList.add('active');
}

function showErrorModal(message) {
    const modal = document.getElementById('errorModal');
    document.getElementById('errorMessage').textContent = message;
    modal.classList.add('active');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('active');
}

// =============================================
// UTILITIES
// =============================================
function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr + 'T00:00:00');
    return date.toLocaleDateString('en-IN', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

function generateBookingRef() {
    const now = new Date();
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const rand = chars[Math.floor(Math.random() * chars.length)] + 
                 chars[Math.floor(Math.random() * chars.length)];
    return `SS-${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}-${rand}${Math.floor(100 + Math.random() * 900)}`;
}

// =============================================
// FORM SUBMISSION VIA HIDDEN IFRAME
// Uses HTML form submission to bypass CORS
// and leverage the browser's Google session
// =============================================
function submitViaIframe(formData) {
    return new Promise((resolve, reject) => {
        // Create a unique ID for this submission
        const submissionId = 'submit_' + Date.now();
        
        // Create hidden iframe
        const iframe = document.createElement('iframe');
        iframe.name = submissionId;
        iframe.style.display = 'none';
        document.body.appendChild(iframe);
        
        // Create hidden form
        const hiddenForm = document.createElement('form');
        hiddenForm.method = 'POST';
        hiddenForm.action = CONFIG.APPS_SCRIPT_URL;
        hiddenForm.target = submissionId;
        hiddenForm.style.display = 'none';
        
        // Add a single hidden field with JSON data
        const jsonInput = document.createElement('input');
        jsonInput.type = 'hidden';
        jsonInput.name = 'payload';
        jsonInput.value = JSON.stringify(formData);
        hiddenForm.appendChild(jsonInput);
        
        document.body.appendChild(hiddenForm);
        
        // Set timeout for the submission
        const timeout = setTimeout(() => {
            cleanup();
            // We resolve instead of reject because with iframe submissions
            // to Apps Script, we can't always read the response
            resolve({ status: 'submitted' });
        }, 15000);
        
        // Listen for iframe load (indicates response received)
        iframe.addEventListener('load', () => {
            clearTimeout(timeout);
            // Give it a moment for any redirects
            setTimeout(() => {
                cleanup();
                resolve({ status: 'success' });
            }, 1000);
        });
        
        iframe.addEventListener('error', () => {
            clearTimeout(timeout);
            cleanup();
            reject(new Error('Submission failed'));
        });
        
        // Submit the form
        hiddenForm.submit();
        
        function cleanup() {
            try {
                if (hiddenForm.parentNode) hiddenForm.remove();
                if (iframe.parentNode) iframe.remove();
            } catch(e) {}
        }
    });
}

// =============================================
// FORM SUBMISSION
// =============================================
async function handleSubmit(e) {
    e.preventDefault();

    const form = e.target;
    if (!validateForm(form)) {
        showErrorModal('Please fill in all required fields correctly.');
        return;
    }

    const submitBtn = document.getElementById('submitBtn');
    const btnText = submitBtn.querySelector('.btn-text');
    const btnLoading = submitBtn.querySelector('.btn-loading');

    // Disable button and show loading
    submitBtn.disabled = true;
    btnText.style.display = 'none';
    btnLoading.style.display = 'inline-flex';

    const bookingRef = generateBookingRef();

    const formData = {
        guestName: form.guestName.value.trim(),
        guestEmail: form.guestEmail.value.trim(),
        guestPhone: form.guestPhone.value.trim(),
        guestAddress: form.guestAddress.value.trim(),
        bookingDate: form.bookingDate.value,
        bookingTime: form.bookingTime.value,
        mealSession: form.mealSession.value,
        numberOfGuests: form.numberOfGuests.value,
        venue: form.venue.value,
        specialRequests: form.specialRequests.value.trim(),
        bookingRef: bookingRef,
        timestamp: new Date().toISOString()
    };

    try {
        // Step 1: Show progress
        showToast('Step 1/3', 'Saving to booking records...');

        // Submit via hidden iframe (bypasses CORS, uses browser Google session)
        await submitViaIframe(formData);

        showToast('Step 2/3', 'AI is crafting a personalized email...');
        
        // Wait for processing (Gemini generation takes a few seconds)
        await new Promise(resolve => setTimeout(resolve, 4000));
        
        showToast('Step 3/3', 'Sending confirmation email...');
        await new Promise(resolve => setTimeout(resolve, 3000));

        hideToast();
        formData.bookingRef = bookingRef;
        showSuccessModal(formData);
        form.reset();
        clearValidation(form);

    } catch (error) {
        console.error('Booking error:', error);
        hideToast();
        showErrorModal(error.message || 'Failed to process booking. Please check your connection and try again.');
    } finally {
        submitBtn.disabled = false;
        btnText.style.display = 'inline-flex';
        btnLoading.style.display = 'none';
    }
}

function clearValidation(form) {
    form.querySelectorAll('.valid, .invalid').forEach(el => {
        el.classList.remove('valid', 'invalid');
    });
}

// =============================================
// EVENT LISTENERS
// =============================================
document.addEventListener('DOMContentLoaded', () => {
    // Init particles
    initParticles();

    // Set min date to today
    const dateInput = document.getElementById('bookingDate');
    const today = new Date().toISOString().split('T')[0];
    dateInput.setAttribute('min', today);

    // Form submission
    const form = document.getElementById('bookingForm');
    form.addEventListener('submit', handleSubmit);

    // Real-time validation
    const inputs = form.querySelectorAll('input, select, textarea');
    inputs.forEach(input => {
        input.addEventListener('blur', () => validateField(input));
        input.addEventListener('input', () => {
            if (input.classList.contains('invalid')) {
                validateField(input);
            }
        });
    });

    // Reset button
    document.getElementById('resetBtn').addEventListener('click', () => {
        form.reset();
        clearValidation(form);
    });

    // Modal close buttons
    document.getElementById('modalCloseBtn').addEventListener('click', () => {
        closeModal('successModal');
    });
    document.getElementById('errorCloseBtn').addEventListener('click', () => {
        closeModal('errorModal');
    });

    // Close modal on overlay click
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                overlay.classList.remove('active');
            }
        });
    });

    // Close modal on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-overlay.active').forEach(m => {
                m.classList.remove('active');
            });
        }
    });
});
