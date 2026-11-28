/* global Office, PowerPoint */
(function () {
  const statusEl = document.getElementById('status');
  const topicEl = document.getElementById('topic');
  const slideCountEl = document.getElementById('slideCount');
  const btnGenerate = document.getElementById('btnGenerateDeck');
  const btnRewrite = document.getElementById('btnRewrite');
  const btnNotes = document.getElementById('btnNotes');

  let officeReady = false;

  function setStatus(msg) {
    if (statusEl) statusEl.textContent = msg;
  }

  function setBusy(busy) {
    [btnGenerate, btnRewrite, btnNotes].forEach((b) => {
      if (b) b.disabled = busy;
    });
  }

  if (typeof Office !== 'undefined' && Office.onReady) {
    Office.onReady((info) => {
      if (info.host === Office.HostType.PowerPoint) {
        officeReady = true;
        setStatus('Connected to Microsoft PowerPoint. Ready to insert slides or edit selection.');
      } else {
        setStatus('Preview mode outside PowerPoint. Sideload manifest.xml inside PowerPoint to manipulate open decks.');
      }
    });
  } else {
    setStatus('Office.js host not detected. Open inside PowerPoint via manifest.xml.');
  }

  async function generateDeckIntoPowerPoint() {
    const prompt = (topicEl && topicEl.value || '').trim();
    if (!prompt) {
      setStatus('Please enter a presentation topic first.');
      return;
    }
    const slideCount = Number((slideCountEl && slideCountEl.value) || 8);
    setBusy(true);
    setStatus('Planning slides with LUNA AI...');

    try {
      const res = await fetch('/api/presentations/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: prompt,
          slideCount,
          theme: 'modern',
          audience: 'Executive & Technical Stakeholders',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to plan presentation');

      const deck = data.presentation;
      if (!officeReady || typeof PowerPoint === 'undefined') {
        setStatus(`Planned ${deck.slides.length} slides ("${deck.title}"). Open this taskpane inside PowerPoint to insert them into the active presentation.`);
        return;
      }

      setStatus(`Inserting ${deck.slides.length} slides into active PowerPoint deck...`);
      await PowerPoint.run(async (context) => {
        const slides = context.presentation.slides;
        for (const s of deck.slides) {
          slides.add();
        }
        await context.sync();
        slides.load('items');
        await context.sync();

        const startIdx = Math.max(0, slides.items.length - deck.slides.length);
        for (let i = 0; i < deck.slides.length; i++) {
          const slide = slides.items[startIdx + i];
          const spec = deck.slides[i];
          const bodyLines = (spec.bullets || spec.leftPoints || []).map((b) => '• ' + b).join('\n');
          slide.shapes.addTextBox(spec.title, { left: 48, top: 36, width: 624, height: 60 });
          if (bodyLines) {
            slide.shapes.addTextBox(bodyLines, { left: 48, top: 112, width: 624, height: 340 });
          }
        }
        await context.sync();
      });

      setStatus(`Inserted ${deck.slides.length} slides for "${deck.title}" into PowerPoint.`);
    } catch (err) {
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function rewriteSelectedText() {
    if (!officeReady || typeof Office === 'undefined') {
      setStatus('Select text on a PowerPoint slide to rewrite it with LUNA AI.');
      return;
    }
    setBusy(true);
    setStatus('Reading selected slide text...');
    Office.context.document.getSelectedDataAsync(Office.CoercionType.Text, async (result) => {
      try {
        if (result.status !== Office.AsyncResultStatus.Succeeded || !result.value) {
          throw new Error('No text selected on the current slide.');
        }
        const selectedText = String(result.value);
        setStatus('Refining text with LUNA AI...');
        const res = await fetch('/api/gemini/utility', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            task: 'rewrite_slide_text',
            content: selectedText,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Rewrite failed');

        Office.context.document.setSelectedDataAsync(data.result, { coercionType: Office.CoercionType.Text }, (writeRes) => {
          if (writeRes.status === Office.AsyncResultStatus.Succeeded) {
            setStatus('Updated selected slide text.');
          } else {
            setStatus('Could not overwrite selection: ' + writeRes.error.message);
          }
        });
      } catch (err) {
        setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setBusy(false);
      }
    });
  }

  async function generateSpeakerNotes() {
    if (!officeReady || typeof PowerPoint === 'undefined') {
      setStatus('Open inside PowerPoint to generate speaker notes for the active slide.');
      return;
    }
    setBusy(true);
    setStatus('Reading active slide content...');
    try {
      let slideText = '';
      await PowerPoint.run(async (context) => {
        const selectedSlides = context.presentation.getSelectedSlides();
        selectedSlides.load('items');
        await context.sync();
        if (selectedSlides.items.length === 0) {
          throw new Error('Please select a slide first.');
        }
        const slide = selectedSlides.items[0];
        slide.shapes.load('items');
        await context.sync();
        for (const shape of slide.shapes.items) {
          shape.textFrame.textRange.load('text');
        }
        await context.sync();
        slideText = slide.shapes.items
          .map((sh) => sh.textFrame && sh.textFrame.textRange ? sh.textFrame.textRange.text : '')
          .filter(Boolean)
          .join('\n');
      });

      const res = await fetch('/api/gemini/utility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'speaker_notes',
          content: slideText || 'General presentation slide',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate speaker notes');
      setStatus(`Speaker Notes Ready:\n\n${data.result}`);
    } catch (err) {
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  if (btnGenerate) btnGenerate.addEventListener('click', generateDeckIntoPowerPoint);
  if (btnRewrite) btnRewrite.addEventListener('click', rewriteSelectedText);
  if (btnNotes) btnNotes.addEventListener('click', generateSpeakerNotes);
})();
