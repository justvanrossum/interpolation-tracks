let utils;

export function start(editorController, pluginPath, fontraInternals) {
  const glyphSelector =
    fontraInternals.editor.visualizationLayerDefinitions.glyphSelector;

  utils = fontraInternals.core.utils;

  const visLayer = {
    identifier: "testing.plugin.2",
    name: "testing.plugin",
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

      for (const path of nliPaths) {
        context.stroke(path);
      }
    },
  };

  editorController.registerVisualizationLayerDefinition(visLayer);

  editorController.sceneController.addCurrentGlyphChangeListener((event) => {
    update(editorController);
  });

  editorController.sceneSettingsController.addKeyListener(
    ["fontLocationSourceMapped", "glyphLocation", "selectedGlyph", "selection"],
    utils.throttleCalls(() => update(editorController), 20),
  );
}

let nliPaths = [];

async function update(editorController) {
  if (!editorController.sceneModel.selectedGlyph?.isEditing) {
    return;
  }

  const positionedGlyph =
    editorController.sceneModel.getSelectedPositionedGlyph();

  if (!positionedGlyph) {
    return;
  }

  const varGlyph = positionedGlyph.varGlyph;

  const splitLoc = varGlyph.model.splitDiscreteLocation(
    editorController.sceneSettings.fontLocationSourceMapped,
  );
  const key = JSON.stringify(splitLoc.discreteLocation);
  let { model, usedKey, errors } = varGlyph.model._getModel(key);
  const location = varGlyph.model.normalizeLocation(splitLoc.location);

  const discreteDeltas = await varGlyph.getDeltasAsync();

  const axisNames = new Set(
    editorController.fontController.fontAxes
      .map(({ name }) => name)
      .slice(0, 3),
  ); // TODO: UI

  const piecewiseAxisValues = getPiecewiseAxisValues(axisNames, model.supports);

  const { point: pointSelection } = utils.parseSelection(
    editorController.sceneSettings.selection,
  );

  if (pointSelection?.length) {
    const selectedPointSources = pointSelection.map((pointIndex) =>
      discreteDeltas.sources[usedKey].map((glyph) =>
        glyph.path.getPoint(pointIndex),
      ),
    );

    const selectedPointDeltas = selectedPointSources.map((pointSources) =>
      model.getDeltas(pointSources),
    );

    const paths = new Array(pointSelection.length).fill(null);

    pairwise(piecewiseAxisValues, (minValue, maxValue) => {
      const polynomials = getSupportPolynomials(
        location,
        model.supports,
        axisNames,
        minValue,
        maxValue,
      );

      for (const index of utils.range(pointSelection.length)) {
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
    });

    nliPaths = paths;
  } else {
    nliPaths = [];
  }

  editorController.canvasController.requestUpdate();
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

function getPiecewiseAxisValues(axisNames, supports) {
  const piecewiseAxisValues = new Set();

  for (const support of supports) {
    for (const [axis, [lower, peak, upper]] of Object.entries(support)) {
      if (axisNames.has(axis)) {
        piecewiseAxisValues.add(lower);
        piecewiseAxisValues.add(peak);
        piecewiseAxisValues.add(upper);
      }
    }
  }

  return [...piecewiseAxisValues].sort((a, b) => a - b);
}

function getSupportPolynomials(
  location,
  supports,
  axisNames,
  minValue,
  maxValue,
) {
  return supports.map((support) =>
    getSupportPolynomial(location, support, axisNames, minValue, maxValue),
  );
}

function getSupportPolynomial(
  location,
  support,
  axisNames,
  minValue,
  maxValue,
) {
  let polynomial = [1.0];

  for (const [axis, [lower, peak, upper]] of Object.entries(support)) {
    if (peak === 0.0) {
      continue;
    }
    if (lower > peak || peak > upper) {
      continue;
    }
    if (lower < 0.0 && upper > 0.0) {
      continue;
    }

    if (axisNames.has(axis)) {
      // movement
      const scalarMinimum = calcScalar(minValue, lower, peak, upper);
      const scalarMaximum = calcScalar(maxValue, lower, peak, upper);

      if (!scalarMinimum && !scalarMaximum) {
        polynomial = [];
        break;
      }

      polynomial = polyMul(polynomial, [
        scalarMinimum,
        scalarMaximum - scalarMinimum,
      ]);
    } else {
      // static
      const v = location[axis] || 0.0;

      if (v === peak) {
        continue;
      }

      const scalar = calcScalar(v, lower, peak, upper);

      if (!scalar) {
        polynomial = [];
        break;
      }

      polynomial = polyMul(polynomial, [scalar]);
    }
  }

  return polynomial;
}

function calcScalar(v, lower, peak, upper) {
  return v === peak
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
