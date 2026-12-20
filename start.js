const VIS_LAYER_ID = "justvanrossum-interpolation-tracks.tracks";

let utils;
let html;
let ObservableController;
let uiUtils;

const defaultSettings = {
  lineOpacity: 128,
  axisColors: {},
  showHiddenAxes: false,
};

let settingsController;
let settings;

export function start(editorController, pluginPath, fontraInternals) {
  const glyphSelector =
    fontraInternals.editor.visualizationLayerDefinitions.glyphSelector;

  utils = fontraInternals.core.utils;
  html = fontraInternals.core.htmlUtils;
  ObservableController =
    fontraInternals.core.observableObject.ObservableController;
  uiUtils = fontraInternals.core.uiUtils;

  settingsController = new ObservableController({ ...defaultSettings });
  settingsController.synchronizeWithLocalStorage(
    "justvanrossum-interpolation-tracks-",
  );
  settings = settingsController.model;

  const visLayer = {
    identifier: VIS_LAYER_ID,
    name: "Interpolation Tracks",
    selectionFunc: glyphSelector("editing"),
    userSwitchable: true,
    defaultOn: true,
    zIndex: 100,
    screenParameters: { strokeWidth: 2 },
    colors: { testColor: "#0D07" },
    colorsDarkMode: { testColor: "#0D07" },
    draw: ({ context, positionedGlyph, parameters, model, controller }) => {
      context.strokeStyle = parameters.testColor;
      context.lineWidth = parameters.strokeWidth;
      context.lineJoin = "round";
      context.lineCap = "round";

      if (!positionedGlyph.glyph.bounds) {
        return;
      }

      for (const { path, color } of interpolationPaths) {
        context.strokeStyle = color ?? parameters.testColor;
        context.stroke(path);
      }
    },
  };

  editorController.registerVisualizationLayerDefinition(visLayer);
  if (editorController.sceneController.addCustomPersistentSettingsKey) {
    editorController.sceneController.addCustomPersistentSettingsKey(
      "interpolationTracksAxes",
      [],
    );
  }

  editorController.sceneController.addCurrentGlyphChangeListener((event) => {
    update(editorController);
  });

  editorController.sceneSettingsController.addKeyListener(
    ["fontLocationSourceMapped", "glyphLocation", "selectedGlyph", "selection"],
    utils.throttleCalls(() => update(editorController), 20),
  );

  setupColors(
    editorController.fontController.axes.axes.map((axis) => axis.name),
  );

  const panel = new InterpolationTracksPanel(
    editorController,
    `${pluginPath}/icon.svg`,
  );
  editorController.addSidebarPanel(panel, "right");

  editorController.fontController.addChangeListener(
    { axes: null },
    (change, isExternalChange) => {
      setupColors(
        editorController.fontController.axes.axes.map((axis) => axis.name),
      );
      update(editorController);
      panel.setupContent();
    },
    false,
  );

  editorController.sceneSettingsController.addKeyListener(
    "interpolationTracksAxes",
    (event) => {
      if (!event.senderInfo?.sentByCheckbox) {
        panel.setupContent();
      }
    },
  );

  editorController.visualizationLayersSettings.addKeyListener(
    VIS_LAYER_ID,
    (event) => {
      if (event.newValue) {
        update(editorController);
      }
    },
  );
}

const defaultColors = [
  "#00C300",
  "#7577FF",
  "#FF3A00",
  "#00CFC7",
  "#F72EFA",
  "#BF9F00",
  "#00A2FF",
  "#FF0048",
];

let axisColors;

function setupColors(axisNames) {
  axisColors = {};

  axisNames.forEach((axisName, index) => {
    axisColors[axisName] =
      settings.axisColors[axisName] ||
      defaultColors[index % defaultColors.length];
  });
}

class InterpolationTracksPanel extends HTMLElement {
  identifier = "justvanrossum-interpolation-tracks";
  name = "Interpolation Tracks";

  panelStyles = `
    .panel-container {
      padding: 1em;
      display: grid;
      gap: 0em;
      height: 100%;
      align-content: start;
      box-sizing: border-box;
    }

    .panel-title {
      font-weight: bold;
      margin-bottom: 0.5em;
    }

    .section-header {
      font-weight: bold;
      margin-top: 0.5em;
      margin-bottom: 0.2em;
    }

    .opacity-slider-container {
      display: grid;
      grid-template-columns: min-content min-content;
      align-items: center;
      gap: 0.5em;
    }

    .opacity-slider-container > input {
      width: 8em;
    }

    .axes-container {
      display: grid;
      grid-template-columns: auto min-content;
      overflow: auto;
    }

    .color-picker {
      background-color: red;
      width: 1.25em;
      height: 1.25em;
    }
  `;

  constructor(editorController, iconPath) {
    super();
    this.iconPath = iconPath;
    this.editorController = editorController;
    this.fontController = editorController.fontController;
    this.attachShadow({ mode: "open" });
    this.setupContent();

    settingsController.addKeyListener("showHiddenAxes", (event) => {
      if (!event.newValue) {
        // Remove hidden axes from the selected axis list
        const hiddenAxisNames = new Set(
          this.fontController.axes.axes
            .filter((axis) => axis.hidden)
            .map((axis) => axis.name),
        );
        this.editorController.sceneSettings.interpolationTracksAxes =
          axisNamesFromSettings(this.editorController.sceneSettings).filter(
            (axisName) => !hiddenAxisNames.has(axisName),
          );
        update(this.editorController);
      }
      this.setupContent();
    });
  }

  setupContent() {
    this.shadowRoot.innerHTML = "";
    this.shadowRoot.appendChild(html.style({}, [this.panelStyles]));

    const axisNames = this.fontController.axes.axes
      .filter(
        (axis) => !axis.values && (!axis.hidden || settings.showHiddenAxes),
      )
      .map((axis) => axis.name);

    this.axesController = new ObservableController(
      Object.fromEntries(
        axisNames.map((axisName) => [
          axisName,
          axisNamesFromSettings(this.editorController.sceneSettings).includes(
            axisName,
          ),
        ]),
      ),
    );

    this.axesController.addListener((event) => {
      this.editorController.sceneSettingsController.setItem(
        "interpolationTracksAxes",
        Object.entries(this.axesController.model)
          .filter(([key, value]) => value)
          .map(([key, value]) => key),
        { sentByCheckbox: true },
      );

      update(this.editorController);

      if (axisNamesFromSettings(this.editorController.sceneSettings).length) {
        this.editorController.visualizationLayersSettings.model[
          VIS_LAYER_ID
        ] = true;
      }
    });

    const container = html.div({ class: "panel-container" }, []);

    container.appendChild(
      html.div({ class: "panel-title" }, ["Interpolation Tracks"]),
    );

    container.appendChild(
      uiUtils.labeledCheckbox(
        "Enabled",
        this.editorController.visualizationLayersSettings,
        VIS_LAYER_ID,
      ),
    );

    container.appendChild(
      uiUtils.labeledCheckbox(
        "Show hidden axes",
        settingsController,
        "showHiddenAxes",
      ),
    );

    const sliderElement = html.input({
      type: "range",
      min: 0,
      max: 255,
      oninput: (event) => {
        settings.lineOpacity = event.target.valueAsNumber;
        const axisNames = this.fontController.axes.axes.map(
          (axis) => axis.name,
        );
        setupColors(axisNames);
        updateColors(axisNames);
      },
    });

    sliderElement.value = settings.lineOpacity;

    container.appendChild(
      html.div({ class: "opacity-slider-container" }, [
        "Opacity",
        sliderElement,
      ]),
    );

    container.appendChild(
      html.div({ class: "section-header" }, ["Show tracks for axes:"]),
    );

    const axesContainer = html.div({ class: "axes-container" });

    for (const axisName of axisNames) {
      axesContainer.appendChild(
        uiUtils.labeledCheckbox(axisName, this.axesController, axisName),
      );
      axesContainer.appendChild(
        html.div({
          class: "color-picker",
          style: `background-color: ${axisColors[axisName]};`,
        }),
      );
    }

    container.appendChild(axesContainer);

    this.shadowRoot.appendChild(container);
  }
}

customElements.define("interpolation-tracks-panel", InterpolationTracksPanel);

let interpolationPaths = [];
let interpolationPathsByAxisName = {};

async function update(editorController) {
  if (!editorController.visualizationLayersSettings.model[VIS_LAYER_ID]) {
    return;
  }

  interpolationPaths = [];

  if (!editorController.sceneModel.selectedGlyph?.isEditing) {
    return;
  }

  const positionedGlyph =
    editorController.sceneModel.getSelectedPositionedGlyph();

  if (!positionedGlyph) {
    return;
  }

  const varGlyph = positionedGlyph.varGlyph;

  if (!varGlyph) {
    return;
  }

  const splitLoc = varGlyph.model.splitDiscreteLocation(
    editorController.sceneSettings.fontLocationSource,
  );
  const key = JSON.stringify(splitLoc.discreteLocation);
  let { model, usedKey, errors } = varGlyph.model._getModel(key);
  const location = varGlyph.model.normalizeLocation(splitLoc.location);

  const discreteDeltas = await varGlyph.getDeltasAsync();

  const { point: pointSelection, component: componentSelection } =
    utils.parseSelection(editorController.sceneSettings.selection);

  if (!pointSelection?.length && !componentSelection?.length) {
    editorController.canvasController.requestUpdate();
    return;
  }

  const fallbackAxisValues = Object.fromEntries(
    editorController.fontController.axes.axes
      .filter((axis) =>
        axisNamesFromSettings(editorController.sceneSettings).includes(
          axis.name,
        ),
      )
      .map((axis) => [
        axis.name,
        axis.maxValue === axis.defaultValue
          ? [-1, 0]
          : axis.minValue === axis.defaultValue
          ? [0, 1]
          : [-1, 0, 1],
      ]),
  );

  const deltas = discreteDeltas.sources[usedKey];

  const selectedPointSources = (
    pointSelection?.map((pointIndex) =>
      deltas.map((glyph) => {
        const { x, y } = glyph.path.getPoint(pointIndex);
        return { x, y };
      }),
    ) ?? []
  ).concat(
    componentSelection?.map((componentIndex) =>
      deltas.map((glyph) => {
        const { translateX: x, translateY: y } =
          glyph.components[componentIndex].transformation;
        return { x, y };
      }),
    ) ?? [],
  );

  const selectedPointDeltas = selectedPointSources.map((pointSources) =>
    model.getDeltas(pointSources),
  );

  interpolationPathsByAxisName = {};

  axisNamesFromSettings(editorController.sceneSettings).forEach(
    (axisName, index) => {
      interpolationPathsByAxisName[axisName] = buildInterpolationPaths(
        axisName,
        location,
        model,
        selectedPointDeltas,
        editorController,
        fallbackAxisValues[axisName],
      );
    },
  );

  updateColors(
    editorController.fontController.axes.axes.map((axis) => axis.name),
  );
}

function updateColors(axisNames) {
  interpolationPaths = [];

  const opacityHex = settings.lineOpacity.toString(16).padStart(2, 0);

  axisNames.forEach((axisName, index) => {
    const paths = interpolationPathsByAxisName[axisName];
    if (!paths) {
      return;
    }

    interpolationPaths.push(
      ...interpolationPathsByAxisName[axisName].map((path) => ({
        path,
        color: axisColors[axisName] + opacityHex,
      })),
    );
  });

  editorController.canvasController.requestUpdate();
}

function buildInterpolationPaths(
  axisName,
  location,
  model,
  selectedPointDeltas,
  editorController,
  fallbackAxisValues,
) {
  const crossAxisMapping = editorController.fontController.crossAxisMapping;

  const polyLocationBase = makePolyLocation(location);

  const sectionLocations = [];

  if (
    !crossAxisMapping.mappings.length ||
    editorController.sceneSettings.fontAxesSkipMapping
  ) {
    const piecewiseAxisValues = getPiecewiseAxisValues(
      axisName,
      model.supports,
    );

    pairwise(piecewiseAxisValues, (minValue, maxValue) => {
      const polyLocation = patchObject(polyLocationBase, axisName, [
        minValue,
        maxValue - minValue,
      ]);
      sectionLocations.push(polyLocation);
    });
  } else {
    pairwise(
      getPiecewiseAxisValues(
        axisName,
        crossAxisMapping.model.supports,
        fallbackAxisValues,
      ),
      (minValue, maxValue) => {
        const polyLocationUnmapped = patchObject(polyLocationBase, axisName, [
          minValue,
          maxValue - minValue,
        ]);

        const polynomials = getSupportPolynomials(
          polyLocationUnmapped,
          crossAxisMapping.model.supports,
        );

        const polyLocationMapped = {};

        for (const [axisName, axisDeltas] of Object.entries(
          crossAxisMapping.deltas,
        )) {
          const terms = [];
          for (const [delta, poly] of utils.zip(axisDeltas, polynomials)) {
            terms.push(polyMul([delta], poly));
          }
          polyLocationMapped[axisName] = polyAdd(
            polyLocationUnmapped[axisName],
            addTerms(terms),
          );
        }

        const piecewiseAxisValueSet = new Set([minValue, maxValue]);

        for (const [axisName, poly] of Object.entries(polyLocationMapped)) {
          if (poly.length != 2) {
            utils.assert(poly.length < 2);
            continue;
          }

          const [axisStartValue, extent] = poly;
          const axisEndValue = axisStartValue + extent;

          const rng = [axisStartValue, axisEndValue].sort((a, b) => a - b);

          const piecewiseAxisValues = getPiecewiseAxisValues(
            axisName,
            model.supports,
          ).filter((value) => rng[0] <= value && value <= rng[1]);

          for (const value of piecewiseAxisValues) {
            piecewiseAxisValueSet.add(
              remap(value, axisStartValue, axisEndValue, minValue, maxValue),
            );
          }
        }

        const piecewiseAxisValues = [...piecewiseAxisValueSet].sort(
          (a, b) => a - b,
        );

        pairwise(piecewiseAxisValues, (pieceMinValue, pieceMaxValue) => {
          const pieceLocation = { ...polyLocationMapped };

          for (const [axisName, poly] of Object.entries(pieceLocation)) {
            if (poly.length != 2) {
              continue;
            }

            const [axisStartValue, extent] = poly;
            const axisEndValue = axisStartValue + extent;

            const mappedMinValue = remap(
              pieceMinValue,
              minValue,
              maxValue,
              axisStartValue,
              axisEndValue,
            );
            const mappedMaxValue = remap(
              pieceMaxValue,
              minValue,
              maxValue,
              axisStartValue,
              axisEndValue,
            );

            pieceLocation[axisName] = [
              mappedMinValue,
              mappedMaxValue - mappedMinValue,
            ];
          }
          sectionLocations.push(pieceLocation);
        });
      },
    );
  }

  const paths = new Array(selectedPointDeltas.length).fill(null);

  for (const polyLocation of sectionLocations) {
    const polynomials = getSupportPolynomials(polyLocation, model.supports);

    for (const index of utils.range(selectedPointDeltas.length)) {
      const xTerms = [];
      const yTerms = [];
      for (const [point, poly] of utils.zip(
        selectedPointDeltas[index],
        polynomials,
      )) {
        xTerms.push(polyMul([point.x], poly));
        yTerms.push(polyMul([point.y], poly));
      }

      const xPoly = addTerms(xTerms);
      const yPoly = addTerms(yTerms);
      syncPolynomials(xPoly, yPoly);

      let path = paths[index];

      if (!path) {
        path = new Path2D();
        paths[index] = path;
        path.moveTo(xPoly[0], yPoly[0]);
      }

      drawPolynomial(path, xPoly, yPoly);
    }
  }

  return paths.filter((path) => !!path);
}

function makePolyLocation(location, movingAxes) {
  return utils.mapObject(location, ([axisName, value]) => {
    const [minValue, maxValue] = movingAxes?.[axisName] ?? [
      undefined,
      undefined,
    ];
    return [
      axisName,
      minValue !== undefined ? [minValue, maxValue - minValue] : [value],
    ];
  });
}

function patchObject(obj, key, value) {
  const result = { ...obj };
  result[key] = value;
  return result;
}

function addTerms(terms) {
  return terms.reduce((accumulator, current) =>
    accumulator ? polyAdd(accumulator, current) : current,
  );
}

function syncPolynomials(a, b) {
  // pad shortest polynomial with zeroes until its length matches the longest
  const length = Math.max(a.length, b.length);
  const shortest = a.length < b.length ? a : b;
  const i = shortest.length;
  shortest.length = length;
  shortest.fill(0, i);
}

function drawPolynomial(path, xPoly, yPoly) {
  switch (xPoly.length) {
    case 2: {
      // first degree, line
      const [bx, ax] = xPoly;
      const [by, ay] = yPoly;
      const x = ax + bx;
      const y = ay + by;
      path.lineTo(x, y);
      break;
    }
    case 3: {
      // second degree, quadratic bezier
      const [cx, bx, ax] = xPoly;
      const [cy, by, ay] = yPoly;
      const cpx = bx * 0.5 + cx;
      const cpy = by * 0.5 + cy;
      const x = ax + bx + cx;
      const y = ay + by + cy;
      path.quadraticCurveTo(cpx, cpy, x, y);
      break;
    }
    case 4: {
      // third degree, cubic bezier
      const [dx, cx, bx, ax] = xPoly;
      const [dy, cy, by, ay] = yPoly;
      const cp1x = cx / 3.0 + dx;
      const cp1y = cy / 3.0 + dy;
      const cp2x = (bx + cx) / 3.0 + cp1x;
      const cp2y = (by + cy) / 3.0 + cp1y;
      const x = ax + bx + cx + dx;
      const y = ay + by + cy + dy;
      path.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
      break;
    }
    default: {
      // higher than third degree, approximate with line segments
      const N = 50;
      for (let i = 1; i <= N; i++) {
        const t = i / N;
        let x = 0;
        let y = 0;
        const order = xPoly.length - 1;
        for (let power = 0; power < xPoly.length; power++) {
          const tt = t ** power;
          x += xPoly[power] * tt;
          y += yPoly[power] * tt;
        }
        path.lineTo(x, y);
      }
    }
  }
}

function getPiecewiseAxisValues(axisName, supports, fallbackAxisValues) {
  const piecewiseAxisValues = new Set();

  for (const support of supports) {
    for (const [supportAxisName, [lower, peak, upper]] of Object.entries(
      support,
    )) {
      if (supportAxisName === axisName) {
        piecewiseAxisValues.add(lower);
        piecewiseAxisValues.add(peak);
        piecewiseAxisValues.add(upper);
      }
    }
  }

  return piecewiseAxisValues.size
    ? [...piecewiseAxisValues].sort((a, b) => a - b)
    : fallbackAxisValues ?? [];
}

function getSupportPolynomials(polyLocation, supports) {
  return supports.map((support) => getSupportPolynomial(polyLocation, support));
}

function getSupportPolynomial(polyLocation, support) {
  let polynomial = [1.0];

  for (const [axisName, [lower, peak, upper]] of Object.entries(support)) {
    if (peak === 0.0) {
      continue;
    }
    if (lower > peak || peak > upper) {
      continue;
    }
    if (lower < 0.0 && upper > 0.0) {
      continue;
    }

    const polyLocationValue = polyLocation[axisName] ?? [0];

    if (!polyLocationValue.length) {
      polynomial = [];
      break;
    }

    utils.assert(
      polyLocationValue.length === 1 || polyLocationValue.length === 2,
    );

    let polyScalar;

    if (polyLocationValue.length === 2) {
      // movement
      const scalarMinimum = calcScalar(
        polyLocationValue[0],
        lower,
        peak,
        upper,
      );
      const scalarMaximum = calcScalar(
        polyLocationValue[0] + polyLocationValue[1],
        lower,
        peak,
        upper,
      );

      if (!scalarMinimum && !scalarMaximum) {
        polynomial = [];
        break;
      }

      polyScalar = [scalarMinimum, scalarMaximum - scalarMinimum];
    } else {
      // static
      const v = polyLocationValue[0] ?? 0.0;

      if (v === peak) {
        continue;
      }

      const scalar = calcScalar(v, lower, peak, upper);

      if (!scalar) {
        polynomial = [];
        break;
      }

      polyScalar = [scalar];
    }

    polynomial = polyMul(polynomial, polyScalar);
  }

  return polynomial;
}

function calcScalar(v, lower, peak, upper) {
  return v === peak || (peak === 1 && v > peak) || (peak === -1 && v < peak)
    ? 1.0
    : v <= lower || upper <= v
    ? 0
    : v < peak
    ? (v - lower) / (peak - lower)
    : (v - upper) / (peak - upper);
}

function pairwise(arr, func) {
  for (let i = 0; i < arr.length - 1; i++) {
    func(arr[i], arr[i + 1]);
  }
}

// Polynomial funcs, derived from poly.py from Python 1.5.2

// A polynomial is represented by a list of coefficients, e.g.,
// [1, 10, 5] represents 1*x**0 + 10*x**1 + 5*x**2 (or 1 + 10x + 5x**2).
// There is no way to suppress internal zeros; trailing zeros are
// taken out by polyNormalize().

function polyNormalize(p) {
  p = [...p];

  while (p.length && !p.at(-1)) {
    p.pop();
  }

  return p;
}

function polyAdd(a, b) {
  if (a.length < b.length) {
    [a, b] = [b, a]; // make sure a is the longest
  }

  const res = [...a];
  for (let i = 0; i < b.length; i++) {
    res[i] += b[i];
  }

  return polyNormalize(res);
}

function polyOne(power, coeff) {
  // Representation of coeff * x**power
  const res = new Array(power).fill(0);
  res.push(coeff);
  return res;
}

function polyMul(a, b) {
  let res = [];

  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      res = polyAdd(res, polyOne(i + j, a[i] * b[j]));
    }
  }

  return res;
}

// Misc utils

function remap(value, start1, stop1, start2, stop2) {
  // Re-maps a number from one range to another.
  const t = (value - start1) / (stop1 - start1);
  return start2 + (stop2 - start2) * t;
}

function axisNamesFromSettings(settings) {
  return settings.interpolationTracksAxes ?? [];
}
