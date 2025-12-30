document.addEventListener('DOMContentLoaded', function () {
  const input = document.getElementById('breed-input');
  const output = document.getElementById('breed-size-result');
  const button = document.getElementById('breed-search-btn');

  if (output) {
    output.setAttribute('aria-live', 'polite');
  }

  if (!input || !output || !button) {
    console.warn('Breed search input, output, or button is missing.');
    return;
  }

  input.addEventListener('click', function (e) {
    e.stopPropagation();
  });

  const stickyBtnWrapper = document.querySelector('.product-form__btn-wrapper--sticky-mobile-button');
  const stickyBtnContainer = document.querySelector('.product-form__mobile-sticky-button');

  input.addEventListener('focus', () => {
    if (window.innerWidth < 768) {
      if (stickyBtnWrapper) stickyBtnWrapper.style.display = 'none';
      if (stickyBtnContainer) stickyBtnContainer.style.padding = '0';
    }
  });

  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (window.innerWidth < 768) {
        if (stickyBtnWrapper) stickyBtnWrapper.style.display = '';
        if (stickyBtnContainer) stickyBtnContainer.style.padding = '';
      }
    }, 100);
  });

  // Capture the current product page URL
  function getProductPageInfo() {
    const url = window.location.href;
    const pathname = window.location.pathname;
    
    // Determine which product based on URL
    let productName = 'Unknown';
    if (pathname.includes('collapsible') || url.includes('collapsible')) {
      productName = 'Collapsible Crate';
    } else if (pathname.includes('high-anxiety') || pathname.includes('anxiety') || url.includes('anxiety')) {
      productName = 'High Anxiety Crate';
    } else {
      // Try to get from page title or product name element
      const titleElement = document.querySelector('.product__title, h1.product-title, [itemprop="name"]');
      if (titleElement) {
        productName = titleElement.textContent.trim();
      }
    }
    
    return {
      product_page: productName,
      page_url: url
    };
  }

  fetch(window.breedSizeDataUrl)
    .then(response => {
      if (!response.ok) throw new Error('Network response was not ok');
      return response.json();
    })
    .then(breeds => {

      function displayResultText(type, breedName, rawSize, cleanSize, query) {
        if (rawSize.toLowerCase().includes('varies') || query.includes('mix')) {
          const pageInfo = getProductPageInfo();
          dataLayer.push({
            event: 'breed_match_uncertain',
            reason: rawSize.toLowerCase().includes('varies') ? 'varies' : 'mixed breed',
            breed_entered: query,
            breed_query: query,
            product_page: pageInfo.product_page,
            page_url: pageInfo.page_url
          });
      
          output.innerHTML = `🤔 Crate size for mixed breeds can vary. <a href="#" onclick="window.dgchat.methods.launchWidget(); return false;">Chat with an expert</a>`;
        } else {
          const labels = {
            exact: `✅ Recommended crate size: ${rawSize}`,
            alias: `✅ Matched by alias (${breedName}): ${rawSize}`,
            partial: `🔍 Closest match: ${breedName} → ${rawSize}`,
            partialAlias: `🔍 Closest alias match: ${breedName} → ${rawSize}`
          };
          output.textContent = labels[type] || `✅ Crate size: ${rawSize}`;
          highlightSize(cleanSize);
        }
      }

      function highlightSize(sizeString) {
        const pillLabels = document.querySelectorAll(".product-variant-picker__pill-list label");
        let matchFound = false;

        pillLabels.forEach(label => {
          label.classList.remove('flash-outline');
          label.style.outline = "";
          label.style.outlineOffset = "";
        });

        pillLabels.forEach(label => {
          const span = label.querySelector(".pill__label");
          const text = span ? span.innerText.trim() : "";

          if (text === sizeString) {
            label.classList.add('flash-outline');

            const removeFlash = () => {
              label.classList.remove('flash-outline');
              label.removeEventListener('click', removeFlash);
            };

            label.addEventListener('click', removeFlash);
            matchFound = true;
          }
        });

        return matchFound;
      }

      function clearHighlightStyles() {
        const pillLabels = document.querySelectorAll(".product-variant-picker__pill-list label");
        pillLabels.forEach(label => {
          label.classList.remove('flash-outline');
          label.style.outline = "";
          label.style.outlineOffset = "";
        });
      }

      function handleBreedSearch() {
        const query = input.value.trim().toLowerCase();
        const originalQuery = input.value.trim(); // Keep original case
      
        clearHighlightStyles();
      
        window.dataLayer = window.dataLayer || [];
        
        const pageInfo = getProductPageInfo();
        
        // Track every search with breed_query and product page
        dataLayer.push({
          event: 'breed_search',
          breed_query: originalQuery,
          breed_entered: originalQuery,
          product_page: pageInfo.product_page,
          page_url: pageInfo.page_url
        });
      
        if (!query) {
          output.textContent = '❌ Please enter a breed name.';
          return;
        }
      
        const extractSizeOnly = (rawSize) => {
          const match = rawSize.match(/^([0-9]+("|″)?\+?)/);
          return match ? match[1] : rawSize.trim();
        };
      
        const exact = breeds.find(b => b['Dog breed'].toLowerCase() === query);
        if (exact) {
          const rawSize = exact['Impact Dog Crate Size'];
          const cleanSize = extractSizeOnly(rawSize);
          dataLayer.push({
            event: 'breed_match_found',
            match_type: 'exact',
            breed_entered: originalQuery,
            breed_query: originalQuery,
            matched_breed: exact['Dog breed'],
            crate_size: rawSize,
            product_page: pageInfo.product_page,
            page_url: pageInfo.page_url
          });
          displayResultText('exact', exact['Dog breed'], rawSize, cleanSize, query);
          return;
        }
      
        const aliasMatch = breeds.find(b => {
          if (!b.Aliases || !Array.isArray(b.Aliases)) return false;
          return b.Aliases.some(alias => alias.toLowerCase() === query);
        });
        if (aliasMatch) {
          const rawSize = aliasMatch['Impact Dog Crate Size'];
          const cleanSize = extractSizeOnly(rawSize);
          dataLayer.push({
            event: 'breed_match_found',
            match_type: 'alias',
            breed_entered: originalQuery,
            breed_query: originalQuery,
            matched_breed: aliasMatch['Dog breed'],
            crate_size: rawSize,
            product_page: pageInfo.product_page,
            page_url: pageInfo.page_url
          });
          displayResultText('alias', aliasMatch['Dog breed'], rawSize, cleanSize, query);
          return;
        }
      
        const partial = breeds.find(b => b['Dog breed'].toLowerCase().includes(query));
        if (partial) {
          const rawSize = partial['Impact Dog Crate Size'];
          const cleanSize = extractSizeOnly(rawSize);
          dataLayer.push({
            event: 'breed_match_found',
            match_type: 'partial',
            breed_entered: originalQuery,
            breed_query: originalQuery,
            matched_breed: partial['Dog breed'],
            crate_size: rawSize,
            product_page: pageInfo.product_page,
            page_url: pageInfo.page_url
          });
          displayResultText('partial', partial['Dog breed'], rawSize, cleanSize, query);
          return;
        }
      
        const partialAlias = breeds.find(b => {
          if (!b.Aliases || !Array.isArray(b.Aliases)) return false;
          return b.Aliases.some(alias => alias.toLowerCase().includes(query));
        });
        if (partialAlias) {
          const rawSize = partialAlias['Impact Dog Crate Size'];
          const cleanSize = extractSizeOnly(rawSize);
          dataLayer.push({
            event: 'breed_match_found',
            match_type: 'partialAlias',
            breed_entered: originalQuery,
            breed_query: originalQuery,
            matched_breed: partialAlias['Dog breed'],
            crate_size: rawSize,
            product_page: pageInfo.product_page,
            page_url: pageInfo.page_url
          });
          displayResultText('partialAlias', partialAlias['Dog breed'], rawSize, cleanSize, query);
          return;
        }
      
        // No match found - this is the key fix for tracking unmatched breeds
        dataLayer.push({
          event: 'breed_match_not_found',
          breed_entered: originalQuery,
          breed_query: originalQuery,
          product_page: pageInfo.product_page,
          page_url: pageInfo.page_url
        });
      
        output.innerHTML = `❌ No match found for "<strong>${originalQuery}</strong>". Try the full breed name (e.g., "German Shepherd"), or <a href="#" onclick="window.dgchat.methods.launchWidget(); return false;">chat with an expert</a>.`;
        console.warn("❌ No match found for breed:", originalQuery);
      }

      button.addEventListener('click', function (e) {
        e.preventDefault();
        handleBreedSearch();
      });

      input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleBreedSearch();
        }
      });

    })
    .catch(error => {
      console.error('Error loading dog breed sizes:', error);
      output.textContent = '❌ Unable to load breed size data at this time.';
    });
});