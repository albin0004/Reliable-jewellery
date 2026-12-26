document.addEventListener("DOMContentLoaded", () => {

    // ---- Theme Switcher ----
    const themeBtns = document.querySelectorAll(".theme-btn");
    const savedTheme = localStorage.getItem("invoiceTheme") || "gold";

    function applyTheme(theme) {
        // Apply or remove the data-theme attribute on <html>
        if (theme === "gold") {
            document.documentElement.removeAttribute("data-theme");
        } else {
            document.documentElement.setAttribute("data-theme", theme);
        }
        // Update body background to match (needed for dark themes on scroll)
        document.body.style.backgroundColor = getComputedStyle(document.documentElement)
            .getPropertyValue("--bg-color").trim();
        // Mark active button
        themeBtns.forEach(btn => {
            btn.classList.toggle("active", btn.dataset.theme === theme);
        });
        localStorage.setItem("invoiceTheme", theme);
    }

    themeBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            applyTheme(btn.dataset.theme);
        });
    });

    // Apply saved theme on load
    applyTheme(savedTheme);

    // ---- DOM Elements ----
    const dateEl = document.getElementById("current-date");
    const timeEl = document.getElementById("current-time");

    // Header Inputs
    const dollarRateIn = document.getElementById("dollar-rate");
    const hideDollarToggle = document.getElementById("hide-dollar-toggle");
    const dirhamRateIn = document.getElementById("dirham-rate");
    const globalMakingIn = document.getElementById("global-making");
    const globalVatIn = document.getElementById("global-vat");
    const col3HeadingIn = document.getElementById("col3-heading");
    const col3HeadingDecimals = document.getElementById("col3-heading-decimals");

    if (col3HeadingDecimals) {
        col3HeadingDecimals.addEventListener("input", () => {
            let clean = col3HeadingDecimals.value.replace(/^0*\.?/, "").replace(/\D/g, "");
            if (col3HeadingDecimals.value !== clean) {
                col3HeadingDecimals.value = clean;
            }
            if (col3HeadingIn) {
                col3HeadingIn.value = clean ? "0." + clean : "0";
                col3HeadingIn.setAttribute("value", col3HeadingIn.value);
            }
            col3HeadingDecimals.setAttribute("value", clean);
            recalculateAllRows();
        });
        col3HeadingDecimals.addEventListener("paste", (e) => {
            e.preventDefault();
            const pasteData = (e.clipboardData || window.clipboardData).getData('text');
            const clean = pasteData.replace(/^0*\.?/, "").replace(/\D/g, "");
            col3HeadingDecimals.value = clean;
            if (col3HeadingIn) {
                col3HeadingIn.value = clean ? "0." + clean : "0";
                col3HeadingIn.setAttribute("value", col3HeadingIn.value);
            }
            col3HeadingDecimals.setAttribute("value", clean);
            recalculateAllRows();
        });

        const col3HeadingWrapper = document.querySelector(".special-heading .heading-input-wrapper");
        if (col3HeadingWrapper) {
            col3HeadingWrapper.addEventListener("click", () => {
                col3HeadingDecimals.focus();
            });
        }
    }

    const dollarRateGroup = document.querySelector(".dollar-rate-group");
    const toggleLabelText = document.getElementById("toggle-label-text");

    function updateDollarToggleState() {
        if (!hideDollarToggle) return;
        const isHidden = hideDollarToggle.checked;
        if (dollarRateGroup) {
            dollarRateGroup.classList.toggle("is-hidden-in-download", isHidden);
        }
        if (toggleLabelText) {
            toggleLabelText.textContent = isHidden ? "Hidden" : "Hide in Download";
        }
        localStorage.setItem("hideDollarRateInDownload", isHidden ? "true" : "false");
    }

    // Load saved hide dollar rate preference
    if (hideDollarToggle) {
        if (localStorage.getItem("hideDollarRateInDownload") === "true") {
            hideDollarToggle.checked = true;
        }
        updateDollarToggleState();
        hideDollarToggle.addEventListener("change", updateDollarToggleState);
    }

    // Table Elements
    const tableBody = document.getElementById("table-body");
    const addRowBtn = document.getElementById("add-row-btn");

    // Summary Elements
    const discountValIn = document.getElementById("discount-val");
    const finalSubtotalEl = document.getElementById("final-subtotal");
    const finalVatEl = document.getElementById("final-vat");
    const grandTotalEl = document.getElementById("grand-total");
    const grandTotalWordsEl = document.getElementById("grand-total-words");

    // Table Footer Totals
    const totalCol3El = document.getElementById("total-col3");
    const totalGramsEl = document.getElementById("total-grams");
    const totalSubtotalEl = document.getElementById("total-subtotal-col");
    const totalMakingEl = document.getElementById("total-making-col");
    const totalVatEl = document.getElementById("total-vat-col");
    const totalTotalEl = document.getElementById("total-total-col");

    // Image Elements
    const imgUpload = document.getElementById("image-upload");
    const uploadTrigger = document.getElementById("upload-trigger");
    const removeImgBtn = document.getElementById("remove-image");
    const imgContainer = document.getElementById("attached-image-container");
    const attachedImg = document.getElementById("attached-image");

    // ---- Constant Value ----
    const RATIO_TROY_OUNCE = 31.1;

    /**
     * Formats a number:
     * - Hides decimals entirely if the value is a whole number (e.g., 100.00 -> 100).
     * - Shows exact decimal places otherwise, preserving trailing zeros (e.g., 100.50).
     */
    function smartFormat(val, dec = 2) {
        if (val === 0) return "0";

        // Check if the number is effectively an integer after rounding
        const rounded = parseFloat(val.toFixed(dec));
        if (Number.isInteger(rounded)) {
            return rounded.toString();
        }

        // Otherwise, return exactly 'dec' decimal places
        return val.toFixed(dec);
    }

    function getPurityFromRow(rowDiv) {
        const purityIn = rowDiv.querySelector(".purity-input");
        if (purityIn) {
            const val = purityIn.value.trim();
            if (!val) return 0;
            return parseFloat("0." + val) || 0;
        }
        const cell = rowDiv.querySelector(".row-purity");
        if (!cell) return 0;
        const txt = cell.textContent.trim();
        if (!txt) return 0;
        return parseFloat(txt.startsWith("0.") ? txt : "0." + txt) || 0;
    }

    // ---- Real-time Clock ----
    function updateDateTime() {
        const optionsDate = {
            weekday: 'short',
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            timeZone: 'Asia/Dubai'
        };
        const optionsTime = {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
            timeZone: 'Asia/Dubai'
        };

        const now = new Date();
        dateEl.textContent = now.toLocaleDateString('en-US', optionsDate);
        timeEl.textContent = now.toLocaleTimeString('en-US', optionsTime);
    }
    setInterval(updateDateTime, 1000);
    updateDateTime(); // initial call

    // ---- Rate Changes ----
    dollarRateIn.addEventListener("input", recalculateAllRows);
    dirhamRateIn.addEventListener("input", recalculateAllRows);

    // ---- Global Triggers Recalculation ----
    [globalMakingIn, globalVatIn, col3HeadingIn, discountValIn].forEach(input => {
        if (input) input.addEventListener("input", recalculateAllRows);
    });

    // ---- Table Logic ----
    const MAX_ROWS = 12;
    const PASTE_COLUMNS = ["desc", "purity", "gram", "making", "total"];
    let rowCount = 0;

    addRowBtn.addEventListener("click", () => addRow());

    function cleanPurityString(rawVal) {
        return (rawVal || "").trim().replace(/^0*\.?/, "").replace(/\D/g, "");
    }

    function cleanNumericString(rawVal) {
        if (!rawVal) return "";
        const stripped = rawVal.trim().replace(/,/g, "").replace(/[^\d.-]/g, "");
        if (stripped === "" || stripped === "-" || stripped === ".") return "";
        const num = parseFloat(stripped);
        return isNaN(num) ? "" : stripped;
    }

    function parseClipboardGrid(rawText) {
        if (!rawText) return [];
        const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n$/, "");
        const rows = [];
        let currentRow = [];
        let currentCell = "";
        let inQuotes = false;

        for (let i = 0; i < normalized.length; i++) {
            const ch = normalized[i];
            const next = normalized[i + 1];

            if (inQuotes) {
                if (ch === '"' && next === '"') {
                    currentCell += '"';
                    i++;
                } else if (ch === '"') {
                    inQuotes = false;
                } else {
                    currentCell += ch;
                }
            } else {
                if (ch === '"' && currentCell === "") {
                    inQuotes = true;
                } else if (ch === "\t") {
                    currentRow.push(currentCell);
                    currentCell = "";
                } else if (ch === "\n") {
                    currentRow.push(currentCell);
                    rows.push(currentRow);
                    currentRow = [];
                    currentCell = "";
                } else {
                    currentCell += ch;
                }
            }
        }
        currentRow.push(currentCell);
        rows.push(currentRow);
        return rows;
    }

    function insertPlainTextAtSelection(el, text) {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0 && el.contains(selection.anchorNode)) {
            const range = selection.getRangeAt(0);
            range.deleteContents();
            const textNode = document.createTextNode(text);
            range.insertNode(textNode);
            range.setStartAfter(textNode);
            range.collapse(true);
            selection.removeAllRanges();
            selection.addRange(range);
        } else {
            el.textContent = text;
        }
    }

    function setRowPurityValue(rowDiv, rawVal) {
        const clean = cleanPurityString(rawVal);
        const purityIn = rowDiv.querySelector(".purity-input");
        const purityWrapper = rowDiv.querySelector(".purity-wrapper");
        if (purityIn) {
            purityIn.value = clean;
            purityIn.setAttribute("value", clean);
        }
        if (purityWrapper) {
            purityWrapper.classList.toggle("has-value", clean.length > 0);
        }
    }

    function applyPastedGrid(startRow, startColKey, grid) {
        const startColIndex = PASTE_COLUMNS.indexOf(startColKey);
        if (startColIndex === -1 || grid.length === 0) return;

        const existingRows = Array.from(tableBody.querySelectorAll(".item-row"));
        const startRowIndex = existingRows.indexOf(startRow);
        if (startRowIndex === -1) return;

        let truncated = false;

        for (let r = 0; r < grid.length; r++) {
            const targetRowIndex = startRowIndex + r;
            let targetRow = tableBody.querySelectorAll(".item-row")[targetRowIndex];
            if (!targetRow) {
                targetRow = addRow({ silent: true });
                if (!targetRow) {
                    truncated = true;
                    break;
                }
            }

            const rowData = grid[r];
            let touchedPurity = false;
            let touchedGram = false;
            let touchedMaking = false;
            let touchedTotal = false;
            let pastedMakingNonEmpty = false;

            for (let c = 0; c < rowData.length; c++) {
                const colIndex = startColIndex + c;
                if (colIndex >= PASTE_COLUMNS.length) break;

                const colKey = PASTE_COLUMNS[colIndex];
                const rawVal = rowData[c];

                if (colKey === "desc") {
                    targetRow.querySelector(".row-desc").textContent = rawVal.trim();
                } else if (colKey === "purity") {
                    setRowPurityValue(targetRow, rawVal);
                    touchedPurity = true;
                } else if (colKey === "gram") {
                    targetRow.querySelector(".row-gram").textContent = cleanNumericString(rawVal);
                    touchedGram = true;
                } else if (colKey === "making") {
                    const cleanNum = cleanNumericString(rawVal);
                    const makingIn = targetRow.querySelector(".row-making");
                    makingIn.textContent = cleanNum;
                    if (cleanNum !== "" && !isNaN(parseFloat(cleanNum))) {
                        makingIn.dataset.userOverride = "true";
                        pastedMakingNonEmpty = true;
                    } else {
                        makingIn.dataset.userOverride = "false";
                    }
                    touchedMaking = true;
                } else if (colKey === "total") {
                    const cleanNum = cleanNumericString(rawVal);
                    targetRow.querySelector(".row-total").textContent = cleanNum;
                    targetRow.dataset.mode2Base = cleanNum;
                    touchedTotal = true;
                }
            }

            const rowPurity = getPurityFromRow(targetRow);
            const rowGram = parseFloat(targetRow.querySelector(".row-gram").textContent) || 0;

            if ((rowPurity > 0 || rowGram > 0) && !(touchedTotal && !touchedPurity && !touchedGram)) {
                recalculateRow(targetRow, touchedMaking && pastedMakingNonEmpty ? "GLOBAL" : "MODE_1");
            } else if (touchedTotal) {
                recalculateRow(targetRow, "PASTE_MODE_2");
            } else if (touchedMaking) {
                recalculateRow(targetRow, "MAKING_OVERRIDE");
            } else if (touchedPurity || touchedGram) {
                recalculateRow(targetRow, "MODE_1");
            }
        }

        updateSummary();

        if (truncated) {
            alert("Maximum 12 items allowed to perfectly fit on one A4 sheet. Extra rows were not added.");
        }
    }

    function attachCellPasteHandler(el, rowDiv, colKey) {
        el.addEventListener("paste", (e) => {
            const rawText = (e.clipboardData || window.clipboardData).getData("text/plain") ||
                            (e.clipboardData || window.clipboardData).getData("text");
            const grid = parseClipboardGrid(rawText);
            if (grid.length === 0) return;

            e.preventDefault();

            if (grid.length === 1 && grid[0].length === 1) {
                const val = grid[0][0];
                if (colKey === "purity") {
                    setRowPurityValue(rowDiv, val);
                    recalculateRow(rowDiv, "MODE_1");
                    updateSummary();
                } else {
                    const textToInsert = colKey === "desc" ? val : cleanNumericString(val);
                    insertPlainTextAtSelection(el, textToInsert);
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                }
                return;
            }

            applyPastedGrid(rowDiv, colKey, grid);
        });
    }

    function addRow({ silent = false } = {}) {
        if (rowCount >= MAX_ROWS) {
            if (!silent) {
                alert("Maximum 12 items allowed to perfectly fit on one A4 sheet.");
            }
            return null;
        }
        rowCount++;

        const tr = document.createElement("tr");
        tr.className = "item-row";

        tr.innerHTML = `
            <td class="col-no serial-number"></td>
            <td class="col-desc"><div contenteditable="true" class="row-desc editable-cell" data-placeholder="Item details..."></div></td>
            <td class="col-col3 row-col3">0.00</td>
            <td class="col-purity">
                <div class="row-purity purity-wrapper static-prefix-field">
                    <span class="prefix-text">0.</span>
                    <input type="text" class="purity-input field-input" inputmode="numeric" placeholder="" autocomplete="off" spellcheck="false">
                </div>
            </td>
            <td class="col-gram"><div contenteditable="true" class="row-gram editable-cell"></div></td>
            <td class="col-subtotal row-subtotal">0.00</td>
            <td class="col-making"><div contenteditable="true" class="row-making editable-cell"></div></td>
            <td class="col-making-mode no-print">
                <label class="toggle-switch row-making-toggle" title="Normal: making deducted from total | Add: making & VAT added to total">
                    <input type="checkbox" class="making-mode-toggle">
                    <span class="toggle-slider"></span>
                    <span class="toggle-label-text making-mode-label">Normal</span>
                </label>
            </td>
            <td class="col-vat row-vat">0.00</td>
            <td class="col-total"><div contenteditable="true" class="row-total editable-cell"></div></td>
            <td class="col-action no-print">
                <button class="icon-btn remove-row-btn" title="Remove Item">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                </button>
            </td>
        `;

        tableBody.appendChild(tr);
        updateSerialNumbers();

        const descIn = tr.querySelector(".row-desc");
        const purityWrapper = tr.querySelector(".purity-wrapper");
        const purityIn = tr.querySelector(".purity-input");
        const gramIn = tr.querySelector(".row-gram");
        const makingIn = tr.querySelector(".row-making");
        const makingToggle = tr.querySelector(".making-mode-toggle");
        const makingToggleLabel = tr.querySelector(".making-mode-label");
        const totalIn = tr.querySelector(".row-total");
        const removeBtn = tr.querySelector(".remove-row-btn");

        if (descIn) {
            attachCellPasteHandler(descIn, tr, "desc");
        }

        if (purityWrapper && purityIn) {
            purityWrapper.addEventListener("click", () => {
                purityIn.focus();
            });

            purityIn.addEventListener("input", () => {
                const clean = cleanPurityString(purityIn.value);
                if (purityIn.value !== clean) {
                    purityIn.value = clean;
                }
                purityIn.setAttribute("value", clean);
                purityWrapper.classList.toggle("has-value", clean.length > 0);
                recalculateRow(tr, "MODE_1");
                updateSummary();
            });

            attachCellPasteHandler(purityIn, tr, "purity");
        }

        // Mode 1: Gram driven
        gramIn.addEventListener("input", () => {
            recalculateRow(tr, "MODE_1");
            updateSummary();
        });
        attachCellPasteHandler(gramIn, tr, "gram");

        // Making override: user manually edited making amount
        makingIn.addEventListener("input", () => {
            recalculateRow(tr, "MAKING_OVERRIDE");
            updateSummary();
        });
        attachCellPasteHandler(makingIn, tr, "making");

        // Making mode toggle: Normal vs Add making cost to total
        if (makingToggle) {
            makingToggle.addEventListener("change", () => {
                if (makingToggleLabel) {
                    makingToggleLabel.textContent = makingToggle.checked ? "Add" : "Normal";
                }
                recalculateRow(tr, "TOGGLE_MAKING");
                updateSummary();
            });
        }

        // Mode 2: Total given directly
        totalIn.addEventListener("input", () => {
            recalculateRow(tr, "MODE_2");
            updateSummary();
        });
        attachCellPasteHandler(totalIn, tr, "total");

        // Remove row
        removeBtn.addEventListener("click", () => {
            tr.remove();
            rowCount--;
            updateSerialNumbers();
            updateSummary();
        });

        return tr;
    }

    function updateSerialNumbers() {
        const rows = document.querySelectorAll(".item-row");
        rows.forEach((row, index) => {
            row.querySelector(".serial-number").textContent = index + 1;
        });
    }

    function recalculateRow(rowDiv, triggerMode) {
        const dollarVal = parseFloat(dollarRateIn.value) || 0;
        const dirhamRateVal = parseFloat(dirhamRateIn.value) || 0;
        const makingPct = parseFloat(globalMakingIn.value) || 0;
        const vatPct = parseFloat(globalVatIn.value) || 0;
        const col3HeadVal = parseFloat(col3HeadingIn ? col3HeadingIn.value : 0.995) || 0;

        const gramIn = rowDiv.querySelector(".row-gram");
        const makingIn = rowDiv.querySelector(".row-making");
        const totalIn = rowDiv.querySelector(".row-total");
        const makingToggle = rowDiv.querySelector(".making-mode-toggle");

        const col3Disp = rowDiv.querySelector(".row-col3");
        const subDisp = rowDiv.querySelector(".row-subtotal");
        const vatDisp = rowDiv.querySelector(".row-vat");

        const purity = getPurityFromRow(rowDiv);
        const gram = parseFloat(gramIn.textContent) || 0;
        const manualTotal = parseFloat(totalIn.textContent) || 0;
        const isAddMaking = makingToggle ? makingToggle.checked : false;

        let total = 0;
        let making = 0;
        let vat = 0;
        let subtotal = 0;

        const hasPurityAndGram = purity > 0 && gram > 0;

        if (triggerMode === "MODE_1" || (hasPurityAndGram && triggerMode !== "MODE_2" && triggerMode !== "MAKING_OVERRIDE" && triggerMode !== "PASTE_MODE_2")) {
            // Mode 1: Calculate from Gram & Purity
            let col3Item = 0;
            const headingVal = col3HeadingIn ? col3HeadingIn.value.trim() : "0.995";
            if (headingVal === '0.999') {
                col3Item = gram * purity;
            } else if (col3HeadVal > 0) {
                col3Item = (gram * purity) / col3HeadVal;
            }
            col3Disp.textContent = (col3Item || 0).toFixed(2);

            const pricePerGram = (dollarVal / RATIO_TROY_OUNCE) * dirhamRateVal * col3HeadVal;
            const baseAmount = pricePerGram * col3Item;

            // Auto-calculate making from percentage, preserving manual override on GLOBAL / TOGGLE_MAKING
            const manualMaking = parseFloat(makingIn.textContent);
            if (triggerMode === "MODE_1" || isNaN(manualMaking) || makingIn.dataset.userOverride !== "true") {
                making = baseAmount * (makingPct / 100);
                makingIn.textContent = making > 0 ? smartFormat(making, 2) : "";
                makingIn.dataset.userOverride = "false";
            } else {
                making = manualMaking;
            }

            vat = making * (vatPct / 100);
            if (isAddMaking) {
                subtotal = baseAmount;
                total = baseAmount + making + vat;
            } else {
                total = baseAmount;
                subtotal = total - making - vat;
            }

            if (triggerMode === "MODE_1" || triggerMode === "TOGGLE_MAKING" || triggerMode === "GLOBAL") {
                totalIn.textContent = total > 0 ? smartFormat(total, 2) : "";
            }

        } else if (triggerMode === "MAKING_OVERRIDE") {
            // User manually changed the making amount
            makingIn.dataset.userOverride = "true";
            making = parseFloat(makingIn.textContent) || 0;
            vat = making * (vatPct / 100);

            if (isAddMaking) {
                let baseAmount = 0;
                if (hasPurityAndGram) {
                    const headingVal = col3HeadingIn ? col3HeadingIn.value.trim() : "0.995";
                    const col3Item = headingVal === '0.999'
                        ? gram * purity
                        : (col3HeadVal > 0 ? (gram * purity) / col3HeadVal : 0);
                    const pricePerGram = (dollarVal / RATIO_TROY_OUNCE) * dirhamRateVal * col3HeadVal;
                    baseAmount = pricePerGram * col3Item;
                } else {
                    const storedBase = parseFloat(rowDiv.dataset.mode2Base);
                    baseAmount = !isNaN(storedBase) ? storedBase : (parseFloat(rowDiv.dataset.rawSubtotal) || 0);
                }
                subtotal = baseAmount;
                total = subtotal + making + vat;
                totalIn.textContent = total > 0 ? smartFormat(total, 2) : "";
            } else {
                total = parseFloat(totalIn.textContent) || 0;
                subtotal = total - making - vat;
            }

        } else if (triggerMode === "MODE_2" || triggerMode === "PASTE_MODE_2" || manualTotal > 0 || (rowDiv.dataset.mode2Base && parseFloat(rowDiv.dataset.mode2Base) > 0)) {
            // Mode 2: Calculate backwards from Total (or from mode2Base when toggling / global recalc)
            if (triggerMode === "MODE_2") {
                const purityIn = rowDiv.querySelector(".purity-input");
                if (purityIn) {
                    purityIn.value = "";
                    purityIn.removeAttribute("value");
                    const wrapper = rowDiv.querySelector(".purity-wrapper");
                    if (wrapper) wrapper.classList.remove("has-value");
                } else {
                    const purityCell = rowDiv.querySelector(".row-purity");
                    if (purityCell) purityCell.textContent = "";
                }
                gramIn.textContent = "";
                col3Disp.textContent = "0.00";
                makingIn.dataset.userOverride = "false";
                rowDiv.dataset.mode2Base = totalIn.textContent.trim();

                total = manualTotal;
                making = total * (makingPct / 100);
                makingIn.textContent = making > 0 ? smartFormat(making, 2) : "";
                vat = making * (vatPct / 100);
                subtotal = total - making - vat;
            } else if (triggerMode === "PASTE_MODE_2") {
                col3Disp.textContent = "0.00";
                rowDiv.dataset.mode2Base = totalIn.textContent.trim();
                const manualMaking = parseFloat(makingIn.textContent);
                const hasOverride = !isNaN(manualMaking) && makingIn.dataset.userOverride === "true";

                if (isAddMaking) {
                    subtotal = manualTotal;
                    making = hasOverride ? manualMaking : subtotal * (makingPct / 100);
                    if (!hasOverride) {
                        makingIn.textContent = making > 0 ? smartFormat(making, 2) : "";
                    }
                    vat = making * (vatPct / 100);
                    total = subtotal + making + vat;
                    totalIn.textContent = total > 0 ? smartFormat(total, 2) : "";
                } else {
                    total = manualTotal;
                    making = hasOverride ? manualMaking : total * (makingPct / 100);
                    if (!hasOverride) {
                        makingIn.textContent = making > 0 ? smartFormat(making, 2) : "";
                    }
                    vat = making * (vatPct / 100);
                    subtotal = total - making - vat;
                }
            } else {
                const storedBase = parseFloat(rowDiv.dataset.mode2Base);
                const baseAmount = !isNaN(storedBase) ? storedBase : manualTotal;
                if (isNaN(storedBase) && manualTotal > 0) {
                    rowDiv.dataset.mode2Base = totalIn.textContent.trim();
                }

                const manualMaking = parseFloat(makingIn.textContent);
                if (isNaN(manualMaking) || makingIn.dataset.userOverride !== "true") {
                    making = baseAmount * (makingPct / 100);
                    makingIn.textContent = making > 0 ? smartFormat(making, 2) : "";
                    makingIn.dataset.userOverride = "false";
                } else {
                    making = manualMaking;
                }

                vat = making * (vatPct / 100);
                if (isAddMaking) {
                    subtotal = baseAmount;
                    total = baseAmount + making + vat;
                } else {
                    total = baseAmount;
                    subtotal = total - making - vat;
                }
                totalIn.textContent = total > 0 ? smartFormat(total, 2) : "";
            }
        } else {
            col3Disp.textContent = "0.00";
            if (triggerMode === "MODE_1" || triggerMode === "GLOBAL") {
                totalIn.textContent = "";
                if (makingIn.dataset.userOverride !== "true") {
                    makingIn.textContent = "";
                }
            }
        }

        subDisp.textContent = smartFormat(subtotal, 2);
        vatDisp.textContent = smartFormat(vat, 2);

        rowDiv.dataset.rawTotal = total;
        rowDiv.dataset.rawSubtotal = subtotal;
        rowDiv.dataset.rawVat = vat;
        rowDiv.dataset.rawMaking = making;
        rowDiv.dataset.rawGram = parseFloat(gramIn.textContent) || 0;
    }

    function recalculateAllRows() {
        const rows = document.querySelectorAll(".item-row");
        rows.forEach(row => {
            recalculateRow(row, "GLOBAL");
        });
        updateSummary();
    }

    function updateSummary() {
        let sumSubtotal = 0;
        let sumVat = 0;
        let sumTotal = 0;
        let sumMaking = 0;
        let sumGram = 0;
        let sumCol3 = 0;

        const rows = document.querySelectorAll(".item-row");
        rows.forEach(row => {
            sumSubtotal += parseFloat(row.dataset.rawSubtotal) || 0;
            sumVat += parseFloat(row.dataset.rawVat) || 0;
            sumTotal += parseFloat(row.dataset.rawTotal) || 0;
            sumMaking += parseFloat(row.dataset.rawMaking) || 0;
            sumGram += parseFloat(row.dataset.rawGram) || 0;
            sumCol3 += parseFloat(row.querySelector(".row-col3").textContent) || 0;
        });

        const discount = parseFloat(discountValIn.value) || 0;
        const grandTotal = sumTotal - discount;
        const summarySubtotal = grandTotal - sumVat;

        finalSubtotalEl.textContent = smartFormat(summarySubtotal, 2);
        finalVatEl.textContent = smartFormat(sumVat, 2);
        grandTotalEl.textContent = smartFormat(grandTotal, 2);

        // Table footer column totals
        if (totalCol3El) totalCol3El.textContent = (sumCol3 || 0).toFixed(2);
        if (totalGramsEl) totalGramsEl.textContent = smartFormat(sumGram, 2);
        if (totalSubtotalEl) totalSubtotalEl.textContent = smartFormat(sumSubtotal, 2);
        if (totalMakingEl) totalMakingEl.textContent = smartFormat(sumMaking, 2);
        if (totalVatEl) totalVatEl.textContent = smartFormat(sumVat, 2);
        if (totalTotalEl) totalTotalEl.textContent = smartFormat(grandTotal, 2);

        // Grand Total in words
        grandTotalWordsEl.textContent = numberToWords(grandTotal) + " Dirhams Only";
    }

    // ---- Number to Words (AED) ----
    function numberToWords(amount) {
        if (amount === 0) return "Zero";

        const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
            "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
            "Seventeen", "Eighteen", "Nineteen"];
        const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

        function convertBelow1000(n) {
            if (n === 0) return "";
            if (n < 20) return ones[n] + " ";
            if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "") + " ";
            return ones[Math.floor(n / 100)] + " Hundred " + convertBelow1000(n % 100);
        }

        const intPart = Math.floor(Math.abs(amount));
        const decPart = Math.round((Math.abs(amount) - intPart) * 100);

        let words = "";

        if (intPart === 0) {
            words = "Zero";
        } else {
            // Add support for huge numbers (Billions, Millions)
            function numberToWordsComplex(numC) {
                if (numC === 0) return "";
                const billion = Math.floor(numC / 1000000000);
                const million = Math.floor((numC % 1000000000) / 1000000);
                const thousand = Math.floor((numC % 1000000) / 1000);
                const rest = numC % 1000;

                let res = "";
                if (billion) res += convertBelow1000(billion) + "Billion ";
                if (million) res += convertBelow1000(million) + "Million ";
                if (thousand) res += convertBelow1000(thousand) + "Thousand ";
                if (rest) res += convertBelow1000(rest);
                return res;
            }
            words = numberToWordsComplex(intPart);
        }

        words = words.trim();
        if (decPart > 0) {
            words += " and " + convertBelow1000(decPart).trim() + " Fils";
        }

        return (amount < 0 ? "Minus " : "") + words;
    }

    // ---- Image Upload ----
    uploadTrigger.addEventListener("click", () => {
        imgUpload.click();
    });

    imgUpload.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = function (event) {
                attachedImg.src = event.target.result;
                imgContainer.style.display = "block";
                removeImgBtn.style.display = "inline-flex";
            };
            reader.readAsDataURL(file);
        }
    });

    removeImgBtn.addEventListener("click", () => {
        imgUpload.value = "";
        attachedImg.src = "";
        imgContainer.style.display = "none";
        removeImgBtn.style.display = "none";
    });

    function generateInvoiceCanvas() {
        return new Promise((resolve, reject) => {
            // Sync input values so html2canvas captures them
            const inputsToSync = document.querySelectorAll("#invoice input");
            inputsToSync.forEach(input => {
                input.setAttribute('value', input.value);
            });

            const element = document.getElementById("invoice");
            const noPrintElements = document.querySelectorAll(".no-print");

            const ratesInfoEl = element.querySelector(".rates-info");
            const origRatesDisplay = ratesInfoEl ? ratesInfoEl.style.display : "";

            // Hide UI-only elements before capture
            noPrintElements.forEach(el => el.style.display = "none");
            element.classList.add("capture-mode");
            if (hideDollarToggle && hideDollarToggle.checked) {
                element.classList.add("hide-dollar-in-capture");
                if (ratesInfoEl) ratesInfoEl.style.setProperty("display", "none", "important");
            }

            // ── Render invoice at exactly A4 portrait pixel width (150 DPI) ──
            // A4 portrait @ 150 DPI = 1240px wide → scale 2 = 2480px (= A4 @ 300 DPI)
            const CAPTURE_WIDTH = 1240;

            const originalWidth = element.style.width;
            const originalMaxWidth = element.style.maxWidth;
            const originalMinWidth = element.style.minWidth;
            element.style.width = CAPTURE_WIDTH + "px";
            element.style.maxWidth = CAPTURE_WIDTH + "px";

            // Also shrink table to fit A4 width (override min-width temporarily)
            const table = element.querySelector("#items-table");
            const origTableMinWidth = table ? table.style.minWidth : "";
            if (table) table.style.minWidth = "0";

            html2canvas(element, {
                scale: 2,                       // 2× → 2480px wide = A4 at 300 DPI
                useCORS: true,
                logging: false,
                backgroundColor: "#ffffff",
                windowWidth: CAPTURE_WIDTH
            }).then(canvas => {
                // ── Restore element ──────────────────────────────────
                element.style.width = originalWidth;
                element.style.maxWidth = originalMaxWidth;
                element.style.minWidth = originalMinWidth;
                if (table) table.style.minWidth = origTableMinWidth;
                noPrintElements.forEach(el => el.style.display = "");
                if (ratesInfoEl) ratesInfoEl.style.display = origRatesDisplay;
                element.classList.remove("capture-mode", "hide-dollar-in-capture");

                // ── Dynamic Height (Cropped to Content) ────────────────────────────
                const A4_W = 2480;

                // canvas.width is already 2480 (1240 × scale 2)
                const drawW = Math.min(canvas.width, A4_W);
                const drawH = Math.round((canvas.height / canvas.width) * drawW);

                const a4Canvas = document.createElement("canvas");
                a4Canvas.width = A4_W;
                a4Canvas.height = drawH;
                const ctx = a4Canvas.getContext("2d");

                // White background
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, A4_W, drawH);

                ctx.drawImage(canvas, 0, 0, drawW, drawH);

                resolve(a4Canvas);
            }).catch(err => {
                // Restore element on error
                element.style.width = originalWidth;
                element.style.maxWidth = originalMaxWidth;
                if (table) table.style.minWidth = origTableMinWidth;
                noPrintElements.forEach(el => el.style.display = "");
                if (ratesInfoEl) ratesInfoEl.style.display = origRatesDisplay;
                element.classList.remove("capture-mode", "hide-dollar-in-capture");
                reject(err);
            });
        });
    }

    // ---- Download A4 JPEG ----
    const downloadBtn = document.getElementById("download-btn");
    if (downloadBtn) {
        downloadBtn.addEventListener("click", () => {
            downloadBtn.disabled = true;
            const originalText = downloadBtn.innerHTML;
            downloadBtn.innerHTML = "Generating...";

            generateInvoiceCanvas().then(a4Canvas => {
                // Export as JPEG
                const link = document.createElement("a");
                link.download = "ReliableJewellery_Invoice.jpg";
                link.href = a4Canvas.toDataURL("image/jpeg", 0.98);
                link.click();
            }).catch(err => {
                console.error("Error generating invoice:", err);
                alert("Failed to generate invoice.");
            }).finally(() => {
                downloadBtn.innerHTML = originalText;
                downloadBtn.disabled = false;
            });
        });
    }

    // ---- Share on WhatsApp ----
    const whatsappBtn = document.getElementById("whatsapp-btn");
    if (whatsappBtn) {
        whatsappBtn.addEventListener("click", () => {
            if (!navigator.share) {
                alert("Your browser does not support direct image sharing. Please use 'Download Invoice' and share the file manually.");
                return;
            }

            whatsappBtn.disabled = true;
            const originalText = whatsappBtn.innerHTML;
            whatsappBtn.innerHTML = "Generating Image...";

            generateInvoiceCanvas().then(a4Canvas => {
                a4Canvas.toBlob(blob => {
                    if (!blob) {
                        alert("Failed to generate image.");
                        whatsappBtn.innerHTML = originalText;
                        whatsappBtn.disabled = false;
                        return;
                    }

                    const file = new File([blob], "ReliableJewellery_Invoice.jpg", { type: "image/jpeg" });

                    if (navigator.canShare && navigator.canShare({ files: [file] })) {
                        navigator.share({
                            files: [file]
                        }).catch(err => {
                            if (err.name !== 'AbortError') {
                                alert("Failed to share: " + err.message);
                            }
                        }).finally(() => {
                            whatsappBtn.innerHTML = originalText;
                            whatsappBtn.disabled = false;
                        });
                    } else {
                        alert("Sharing files is not supported by your browser. Please download the invoice instead.");
                        whatsappBtn.innerHTML = originalText;
                        whatsappBtn.disabled = false;
                    }
                }, "image/jpeg", 0.98);
            }).catch(err => {
                console.error("Error sharing invoice:", err);
                alert("An error occurred while generating the image.");
                whatsappBtn.innerHTML = originalText;
                whatsappBtn.disabled = false;
            });
        });
    }

    // Initialize with one row
    addRow();
});
