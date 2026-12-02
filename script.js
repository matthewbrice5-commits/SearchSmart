/* ---------- Theme Toggle ---------- */
const themeToggle = document.getElementById('theme-toggle');

if (localStorage.getItem('theme') === 'dark') {
  document.documentElement.classList.add('dark-theme');
}

if (themeToggle) {
  themeToggle.addEventListener('click', () => {
    document.documentElement.classList.toggle('dark-theme');
    if (document.documentElement.classList.contains('dark-theme')) {
      localStorage.setItem('theme', 'dark');
    } else {
      localStorage.setItem('theme', 'light');
    }
  });
}

/* ---------- Feedback Form ---------- */
const FEEDBACK_API_URL = 'https://bwayygf6vd.execute-api.us-east-2.amazonaws.com/feedback';
const feedbackInput = document.getElementById('feedback-input');
const feedbackSubmit = document.getElementById('feedback-submit');

if (feedbackSubmit) {
  feedbackSubmit.addEventListener('click', async () => {
    const text = feedbackInput.value.trim();
    if (!text) return;

    feedbackSubmit.disabled = true;
    const originalText = feedbackSubmit.textContent;
    feedbackSubmit.textContent = 'Sending...';

    try {
      const res = await fetch(FEEDBACK_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          feedback: text,
          timestamp: new Date().toISOString()
        }),
      });

      if (!res.ok) throw new Error('Failed to send');

      feedbackInput.value = '';
      feedbackSubmit.textContent = 'Sent! ✓';
      feedbackSubmit.classList.add('success');
      
      setTimeout(() => {
        feedbackSubmit.textContent = originalText;
        feedbackSubmit.classList.remove('success');
        feedbackSubmit.disabled = false;
      }, 3000);

    } catch (err) {
      console.error(err);
      feedbackSubmit.textContent = 'Error';
      feedbackSubmit.classList.add('error');
      
      setTimeout(() => {
        feedbackSubmit.textContent = originalText;
        feedbackSubmit.classList.remove('error');
        feedbackSubmit.disabled = false;
      }, 3000);
    }
  });
}

/* ---------- App Logic ---------- */
const SUBMIT_API_URL = 'https://bwayygf6vd.execute-api.us-east-2.amazonaws.com/write';
const POLL_API_URL = 'https://guq9dy97a9.execute-api.us-east-2.amazonaws.com/results';

let isSearching = false;
let pollInterval = null;

const app = document.getElementById('app');
const form = document.getElementById('search-form');
const input = document.getElementById('q');
const submit = document.getElementById('submit');
const submitLabel = document.getElementById('submit-label');
const logo = document.getElementById('logo');
const tagline = document.getElementById('tagline');
const examples = document.getElementById('examples');
const results = document.getElementById('results');

const examplesTrack = document.querySelector('.examples-track');
if (examplesTrack) {
  examplesTrack.innerHTML += examplesTrack.innerHTML;
}

/* ---------- Search ---------- */
input.addEventListener('input', updateSubmitState);

function updateSubmitState() {
  submit.disabled = isSearching || input.value.trim().length < 2;
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  search(input.value);
});

examples.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  input.value = button.textContent;
  search(button.textContent);
});

logo.addEventListener('click', () => {
  input.value = '';
  results.replaceChildren();
  setSearchedLayout(false);
  updateSubmitState();
  input.focus();
  if (pollInterval) clearInterval(pollInterval);
});

function setSearchedLayout(searched) {
  app.classList.toggle('searched', searched);
  tagline.hidden = searched;
  examples.hidden = searched;
}

function setLoading(loading) {
  isSearching = loading;
  submit.classList.toggle('loading', loading);
  submitLabel.textContent = loading ? 'Searching' : 'Search';
  results.setAttribute('aria-busy', String(loading));
  updateSubmitState();
}

async function search(rawQuery) {
  const query = rawQuery.trim();
  if (query.length < 2 || isSearching) return;

  if (pollInterval) clearInterval(pollInterval);

  setSearchedLayout(true);
  setLoading(true);
  renderSkeleton(5); 

  try {
    const res = await fetch(SUBMIT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: query, count: 20 }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status !== 'queued') {
      throw new Error(data.detail || 'Failed to queue search.');
    }

    // NOTE: This expects your Producer Lambda to return the SQS MessageId. 
    // For the DLQ to work, your Producer must also save this ID to DynamoDB as the "job-id".
    const jobId = data['job-id'] || data.message_id;
    console.log(`Job queued successfully. Polling for ID: ${jobId}`);

    pollInterval = setInterval(async () => {
      try {
        const pollRes = await fetch(`${POLL_API_URL}/${jobId}`);
        
        if (!pollRes.ok) {
            if (pollRes.status === 404) return;
            throw new Error(`Polling failed with status: ${pollRes.status}`);
        }

        const pollData = await pollRes.json();

        // 1. Check if COMPLETED
        if (pollData.status === 'complete') {
          clearInterval(pollInterval);
          setLoading(false);
          const products = pollData.results.results || pollData.results || [];
          renderResults(products);
        } 
        
        // 2. Check if FAILED (This is the new DLQ logic)
        else if (pollData.status === 'FAILED' || pollData.status === 'failed') {
          clearInterval(pollInterval);
          setLoading(false);
          // Shows the red error box on your site
          renderError("We couldn't complete your search. The system failed after multiple retries. Please try again later."); 
        }
        
        // 3. Otherwise, it's still PROCESSING, so we do nothing and wait for the next 2-second tick.

      } catch (pollErr) {
        console.error('Polling error:', pollErr);
      }
    }, 2000);

  } catch (err) {
    setLoading(false);
    renderError(err instanceof Error ? err.message : 'Search failed.');
  }
}

/* ---------- Rendering ---------- */
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function safeHref(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function getRealUrl(urlStr) {
  try {
    const url = new URL(urlStr);
    if (url.hostname.includes('google.')) {
      const target = url.searchParams.get('q') || url.searchParams.get('url');
      if (target) return new URL(target).href;
    }
    return url.href;
  } catch {
    return urlStr;
  }
}

function renderSkeleton(count) {
  const wrapper = el('div');
  wrapper.append(el('span', 'sr-only', 'Finding the best places...'));

  for (let i = 0; i < count; i++) {
    const card = el('div', 'skeleton');
    const lines = el('div', 'skeleton-lines');
    lines.append(el('div'), el('div'), el('div'));
    card.append(el('div', 'skeleton-dot'), lines);
    wrapper.append(card);
  }

  results.replaceChildren(wrapper);
}

function renderError(message) {
  const p = el('p', 'error', message);
  p.setAttribute('role', 'alert');
  results.replaceChildren(p);
}

function renderResults(items) {
  if (!items || items.length === 0) {
    results.replaceChildren(
      el('p', 'message', 'No places found. Try a different search.')
    );
    return;
  }

  const list = el('ol', 'result-list');

  items.forEach((item, i) => {
    const li = el('li', 'result');
    li.style.animationDelay = `${i * 40}ms`;

    const body = el('div', 'result-body');
    const head = el('div', 'result-head');
    
    const priceBadge = el('span', 'badge price-badge');
    priceBadge.append(
      el('span', 'sr-only', 'Price: '),
      document.createTextNode(item.price ? `$${item.price}` : 'N/A')
    );

    head.append(el('h3', null, item.name));

    const summary = el('p', 'summary', `Found at ${item.store || 'an online store'}.`);
    body.append(head, summary);

    const href = safeHref(item.url);
    if (href) {
      const realHref = getRealUrl(href);
      
      let labelText = 'View Store ↗';
      try {
        const hostname = new URL(realHref).hostname.replace(/^www\./, '');
        if (hostname.includes('google.')) {
          labelText = `${item.store || 'Store'} ↗`;
        } else {
          labelText = `${hostname} ↗`;
        }
      } catch {
        labelText = `${item.store || 'Store'} ↗`;
      }

      const link = el('a', 'result-link', labelText);
      link.href = realHref;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.append(el('span', 'sr-only', ' (opens in new tab)'));
      body.append(link);
    }

    li.append(body, priceBadge);
    list.append(li);
  });

  results.replaceChildren(list);
}

updateSubmitState();