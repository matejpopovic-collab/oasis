import { useEffect } from "react";

/**
 * Keeps aria-invalid and the field's error message in step with the CSS :user-invalid state,
 * so screen readers hear about an error at the same moment it appears on screen: after the
 * customer has left a field they changed, or tried to submit, never on page load.
 *
 * Give each field aria-invalid="false" and data-error="<id of its error message>". The message
 * is listed in aria-describedby only while it is shown, and an error that appears when a field
 * is left is read out through one polite live region for the page.
 *
 * Pass the element holding the form(s), from a callback ref (`ref={setEl}` with useState), so
 * the listeners attach whenever that element mounts.
 */
export function useUserInvalidAria(el: HTMLElement | null) {
  useEffect(() => {
    if (!el) return;
    const supported = CSS.supports("selector(:user-invalid)");
    const touched = new WeakSet<Element>();
    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let announcedField: Element | null = null;
    const announcer = getAnnouncer();

    const isField = (t: EventTarget | null): t is HTMLInputElement =>
      t instanceof HTMLElement && t.matches("input, select, textarea");

    const isUserInvalid = (f: HTMLInputElement) =>
      supported ? f.matches(":user-invalid") : touched.has(f) && !f.validity.valid;

    const linkError = (f: HTMLInputElement, shown: boolean) => {
      const errorId = f.dataset.error;
      if (!errorId) return;
      const ids = (f.getAttribute("aria-describedby") ?? "")
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) f.setAttribute("aria-describedby", ids.join(" "));
      else f.removeAttribute("aria-describedby");
    };

    const announce = (f: HTMLInputElement) => {
      const error = f.dataset.error && document.getElementById(f.dataset.error);
      if (!error) return;
      const label = f.labels?.[0] && spokenText(f.labels[0]);
      clearTimeout(timer);
      announcer.textContent = "";
      announcedField = f;
      // Wait until the screen reader has read out the field that receives focus next.
      timer = setTimeout(() => {
        announcer.textContent = `${label ? `${label}: ` : ""}${spokenText(error)}`;
      }, 500);
    };

    const sync = (f: HTMLInputElement, withAnnouncement = false) => {
      if (isUserInvalid(f)) {
        if (withAnnouncement && !announced.has(f)) {
          announce(f);
          announced.add(f);
        }
        f.setAttribute("aria-invalid", "true");
        linkError(f, true);
        flagged.add(f);
      } else if (flagged.has(f) || f.getAttribute("aria-invalid") !== "true") {
        f.setAttribute("aria-invalid", "false");
        linkError(f, false);
        flagged.delete(f);
        announced.delete(f);
        if (announcedField === f) {
          clearTimeout(timer);
          announcer.textContent = "";
        }
      }
    };

    const onBlur = (e: Event) => {
      if (!isField(e.target)) return;
      if (e.target.value) touched.add(e.target);
      sync(e.target, true);
    };
    const onInput = (e: Event) => {
      if (isField(e.target) && e.target.hasAttribute("aria-invalid")) sync(e.target);
    };
    const onChange = (e: Event) => {
      if (!isField(e.target)) return;
      touched.add(e.target);
      sync(e.target, true);
    };
    // A failed submit fires 'invalid' on every failing field, even untouched ones. Focus moves
    // to the first of them, which reads out its error, so these aren't announced again.
    const onInvalid = (e: Event) => {
      if (!isField(e.target)) return;
      touched.add(e.target);
      announced.add(e.target);
      sync(e.target);
    };

    el.addEventListener("blur", onBlur, true);
    el.addEventListener("input", onInput);
    el.addEventListener("change", onChange, true);
    el.addEventListener("invalid", onInvalid, true);
    return () => {
      clearTimeout(timer);
      el.removeEventListener("blur", onBlur, true);
      el.removeEventListener("input", onInput);
      el.removeEventListener("change", onChange, true);
      el.removeEventListener("invalid", onInvalid, true);
    };
  }, [el]);
}

/** Text as a screen reader reads it: anything aria-hidden (like a required "*") left out. */
function spokenText(node: Element): string {
  const copy = node.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** One polite live region for the whole page. */
function getAnnouncer(): HTMLElement {
  const existing = document.getElementById("form-announcer");
  if (existing) return existing;
  const div = document.createElement("div");
  div.id = "form-announcer";
  div.setAttribute("aria-live", "polite");
  div.className = "sr-only";
  document.body.append(div);
  return div;
}

/**
 * For forms with noValidate: run the browser's constraint checks without its tooltip (each
 * field shows its own message instead) and take focus to the first field that needs fixing,
 * which reads out its error. Returns true when the form is valid.
 */
export function checkForm(form: HTMLFormElement): boolean {
  if (form.checkValidity()) return true;
  form.querySelector<HTMLElement>(":invalid:not(fieldset)")?.focus();
  return false;
}
