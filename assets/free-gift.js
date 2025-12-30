document.addEventListener("DOMContentLoaded", function () {

  // ------------------------------------------------------------
  // State & Elements
  // ------------------------------------------------------------
  let isSyncing = false;
  let isUpdating = false;
  let lastSyncAt = 0;
  const SYNC_COOLDOWN_MS = 700;
  const cartDrawer = document.querySelector('cart-drawer');

  const now = () => Date.now();

  // ------------------------------------------------------------
  // Helpers: Data fetch & theme settings
  // ------------------------------------------------------------
  async function fetchCart() {
    try {
      const response = await fetch('/cart.js', { credentials: 'same-origin' });
      if (!response.ok) throw new Error("Failed to fetch cart data");
      return await response.json();
    } catch (error) {
      console.warn('[FreeGift] Cart fetch failed:', error);
      return { items: [] };
    }
  }

  function getThemeSettings() {
    const defaults = { enable_cart_free_gift: false, cart_required_products: [], cart_freegifts_list: [] };
    return window.themeSettings || defaults;
  }

  async function updateCart(itemKey, quantity) {
    try {
      const r = await fetch('/cart/change.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ id: itemKey, quantity })
      });
      if (!r.ok) {
        console.warn('[FreeGift] Cart update failed:', await r.text());
      }
    } catch (error) {
      console.warn('[FreeGift] Cart update error:', error);
    }
    updateCartDrawer();
  }

  // ------------------------------------------------------------
  // Metafield reader (from cart DOM)
  // ------------------------------------------------------------
  function getGiftVariantFromMetafield(parentItemKey, giftProductId) {
    try {
      const selector = `[data-line-item-key="${parentItemKey}"]`;
      const cartElement = document.querySelector(selector);
      if (!cartElement) return null;

      const metafieldData = cartElement.getAttribute('data-gift-variant-map');
      if (!metafieldData) return null;

      const giftMap = JSON.parse(metafieldData);
      const match = giftMap.find(item => Number(item.product_id) === Number(giftProductId));
      return match ? match.variant_id : null;
    } catch (error) {
      console.warn('[FreeGift] Metafield read error:', error);
      return null;
    }
  }

  // ------------------------------------------------------------
  // Parsing & matching logic
  // ------------------------------------------------------------
  function extractSizeFromTitle(variantTitle) {
    if (!variantTitle) return null;
    const str = String(variantTitle).toLowerCase();

    const m = str.match(/\b(20|24|30|34|36|40|42|48|54)\s*(?:"|(?:\s*inch))?\s*\+?/i);
    if (!m) return null;

    const after = str.slice(m.index + m[0].length - 1, m.index + m[0].length + 2);
    const hasPlus = /\+/.test(m[0]) || /\+/.test(after);

    const base = m[1];
    return (hasPlus && base === '40') ? '40+' : base;
  }

  function findFamilyPreference(parentTitle) {
    const t = (parentTitle || '').toLowerCase();
    if (t.includes('high anxiety') || /\bha\b/.test(t)) return 'ha';
    if (t.includes('collapsible')) return 'collapsible';
    if (t.includes('stationary')) return 'stationary';
    return '';
  }

  const norm = s => String(s || '')
    .toLowerCase()
    .replace(/[\(\)\[\]\{\},.&/\\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  function titleHasHA(s) {
    const tl = norm(s);
    return /\bhigh anxiety\b/.test(tl) || /\bha\b/.test(tl);
  }

  function titleHasStationary(s) {
    return /\bstationary\b/.test(norm(s));
  }

  function titleHasCollapsible(s) {
    return /\bcollapsible\b/.test(norm(s));
  }

  function findMatchingVariant(giftProduct, parentItem) {
    if (!giftProduct?.variants?.length) return null;

    const parentTitle = `${parentItem.product_title || ''} ${parentItem.variant_title || ''}`.trim();
    const parentSize = extractSizeFromTitle(parentItem.variant_title);
    const familyPref = findFamilyPreference(parentTitle);

    const metafieldVariant = getGiftVariantFromMetafield(parentItem.key, giftProduct.id);
    if (metafieldVariant) {
      const v = giftProduct.variants.find(x => Number(x.id) === Number(metafieldVariant));
      if (v) return v.id;
    }

    const shaped = giftProduct.variants.map(v => ({
      id: v.id,
      title: v.title,
      size: extractSizeFromTitle(v.title),
      hasHA: titleHasHA(v.title),
      hasStationary: titleHasStationary(v.title),
      hasCollapsible: titleHasCollapsible(v.title)
    }));

    let candidates = shaped.filter(v => parentSize ? v.size === parentSize : true);

    if (familyPref === 'ha') {
      const haFirst = candidates.find(v => v.hasHA);
      if (haFirst) return haFirst.id;
    }

    if (familyPref === 'collapsible') {
      const nonHA = candidates.find(v => !v.hasHA);
      if (nonHA) return nonHA.id;
    }

    if (familyPref !== 'ha') {
      const nonHAdefault = candidates.find(v => !v.hasHA);
      if (nonHAdefault) return nonHAdefault.id;
    }

    if (candidates.length) return candidates[0].id;
    return giftProduct.variants[0]?.id || null;
  }

  // ------------------------------------------------------------
  // Gift Add / Remove
  // ------------------------------------------------------------
  async function autoAddFreeGift(variantId, quantity, parentProductKey = "none") {
    const properties = { '_isGift': "true", '_freeGiftParent': String(parentProductKey) };
    try {
      const response = await fetch('/cart/add.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ id: variantId, quantity, properties })
      });
      if (!response.ok) {
        console.warn('[FreeGift] Gift add failed:', await response.text());
      }
    } catch (error) {
      console.warn('[FreeGift] Gift add error:', error);
    }
    updateCartDrawer();
  }

  async function removeAllFreeGifts(cart) {
    const giftItems = (cart.items || []).filter(item => item.properties?.['_isGift'] === 'true');
    const removePromises = giftItems.map(item => updateCart(item.key, 0));
    await Promise.all(removePromises);
  }

  async function removeOrphanedGifts(cart, qualifyingParents) {
    const validParentKeys = new Set(qualifyingParents.map(p => p.key));
    const giftItems = (cart.items || []).filter(item => item.properties?.['_isGift'] === 'true');
    const orphaned = giftItems.filter(item => {
      const parentKey = item.properties?.['_freeGiftParent'];
      return parentKey && !validParentKeys.has(parentKey);
    });
    if (orphaned.length) {
      await Promise.all(orphaned.map(item => updateCart(item.key, 0)));
    }
  }

  // ------------------------------------------------------------
  // Main Sync
  // ------------------------------------------------------------
  async function processGiftProduct(cart, giftProduct, qualifyingParents, totalQuantity) {
    const isSizeSpecific = giftProduct.variants && giftProduct.variants.length > 1;

    if (isSizeSpecific) {
      for (const parent of qualifyingParents) {
        const correctVariantId = findMatchingVariant(giftProduct, parent);
        if (!correctVariantId) continue;

        const existingGift = (cart.items || []).find(item => {
          const isGift = item.properties?.['_isGift'] === 'true';
          const sameProduct = Number(item.product_id) === Number(giftProduct.id);
          const sameParent = item.properties?.['_freeGiftParent'] === String(parent.key);
          return isGift && sameProduct && sameParent;
        });

        if (!existingGift) {
          await autoAddFreeGift(correctVariantId, parent.quantity, parent.key);
        } else {
          const needsVariantUpdate = Number(existingGift.variant_id) !== Number(correctVariantId);
          const needsQuantityUpdate = existingGift.quantity !== parent.quantity;

          if (needsVariantUpdate) {
            await updateCart(existingGift.key, 0);
            await autoAddFreeGift(correctVariantId, parent.quantity, parent.key);
          } else if (needsQuantityUpdate) {
            await updateCart(existingGift.key, parent.quantity);
          }
        }
      }
    } else {
      const primaryParent = qualifyingParents[0];
      const correctVariantId = findMatchingVariant(giftProduct, primaryParent);
      if (!correctVariantId) return;

      const existingGift = (cart.items || []).find(item =>
        item.properties?.['_isGift'] === 'true' &&
        Number(item.product_id) === Number(giftProduct.id)
      );

      if (!existingGift) {
        await autoAddFreeGift(correctVariantId, totalQuantity, primaryParent.key);
      } else if (existingGift.quantity !== totalQuantity) {
        await updateCart(existingGift.key, totalQuantity);
      }
    }
  }

  async function syncFreeGifts() {
    const since = now() - lastSyncAt;
    if (isSyncing || since < SYNC_COOLDOWN_MS) return;

    isSyncing = true;
    lastSyncAt = now();

    const cart = await fetchCart();
    const themeSettings = getThemeSettings();

    if (!themeSettings.enable_cart_free_gift) {
      await removeAllFreeGifts(cart);
      isSyncing = false;
      return;
    }

    const requiredProductIds = (themeSettings.cart_required_products || []).map(p => Number(p.id));
    const giftProducts = themeSettings.cart_freegifts_list || [];

    const qualifyingParents = (cart.items || []).filter(item => requiredProductIds.includes(Number(item.product_id)));
    const totalParentQuantity = qualifyingParents.reduce((sum, item) => sum + item.quantity, 0);

    if (totalParentQuantity > 0 && giftProducts.length) {
      for (const giftProduct of giftProducts) {
        await processGiftProduct(cart, giftProduct, qualifyingParents, totalParentQuantity);
      }
      await removeOrphanedGifts(cart, qualifyingParents);
    } else {
      await removeAllFreeGifts(cart);
    }

    isSyncing = false;
  }

  // ------------------------------------------------------------
  // UI Hook
  // ------------------------------------------------------------
  function updateCartDrawer() {
    if (cartDrawer?.update) {
      try { 
        cartDrawer.update(); 
      } catch (error) {
        console.warn('[FreeGift] Cart drawer update error:', error);
      }
    } else {
      document.dispatchEvent(new CustomEvent('cart:refresh'));
    }
  }

  // ------------------------------------------------------------
  // Listeners & Init
  // ------------------------------------------------------------
  function attachCartListeners() {
    document.addEventListener('cart:updated', () => {
      if (!isUpdating && !isSyncing) {
        isUpdating = true;
        setTimeout(() => {
          syncFreeGifts().finally(() => { isUpdating = false; });
        }, 120);
      }
    });

    document.querySelectorAll("form[action='/cart/add']").forEach(form => {
      form.addEventListener("submit", () => setTimeout(syncFreeGifts, 900));
    });
  }

  function attachQuantityListeners() {
    document.querySelectorAll("[data-quantity-input]").forEach(input => {
      input.addEventListener("change", () => setTimeout(syncFreeGifts, 500));
    });
  }

  function attachRemoveListeners() {
    document.querySelectorAll("[data-cart-remove]").forEach(button => {
      button.addEventListener("click", () => setTimeout(syncFreeGifts, 500));
    });
  }

  if (cartDrawer) {
    let observerTimeout;
    const observer = new MutationObserver(mutations => {
      if (!isSyncing && mutations.some(m => m.addedNodes.length || m.removedNodes.length)) {
        clearTimeout(observerTimeout);
        observerTimeout = setTimeout(syncFreeGifts, 400);
      }
    });
    try {
      observer.observe(cartDrawer, { childList: true, subtree: true });
    } catch (error) {
      console.warn('[FreeGift] MutationObserver error:', error);
    }
  }

  attachCartListeners();
  attachQuantityListeners();
  attachRemoveListeners();

  setTimeout(syncFreeGifts, 250);
});