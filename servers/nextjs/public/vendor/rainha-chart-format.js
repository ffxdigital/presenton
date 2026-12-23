/* IA-1F, itens 4 a 6: eixo em zero com degraus redondos, números no formato brasileiro e
 * categoria sem a variação dentro do nome. Vale para qualquer gráfico Chart.js do app. */
(function (root) {
  var LOCALE = "pt-BR";
  var VARIATION = /\s*\(?[+\-−]\s?\d+(?:[.,]\d+)?\s?%\)?\s*$/;
  var SKIP = { pie: 1, doughnut: 1, radar: 1, polarArea: 1, scatter: 1, bubble: 1 };

  function format(value) {
    return value.toLocaleString(LOCALE, { maximumFractionDigits: 2 });
  }

  /* Troca, dentro do texto do rótulo, o número cru pelo mesmo número formatado. */
  function localize(label, value) {
    if (typeof value !== "number" || !isFinite(value)) return label;
    if (typeof label === "number") return format(label);
    if (typeof label !== "string") return label;
    var forms = [String(value), value.toFixed(2), value.toFixed(1)];
    for (var i = 0; i < forms.length; i += 1) {
      var at = label.indexOf(forms[i]);
      if (at >= 0) return label.slice(0, at) + format(value) + label.slice(at + forms[i].length);
    }
    return label;
  }

  function numericValue(raw) {
    if (typeof raw === "number") return raw;
    if (raw && typeof raw === "object") return raw.y != null ? raw.y : raw.value;
    return raw;
  }

  function apply(config) {
    var options = config.options || (config.options = {});
    var data = config.data || {};
    var datasets = data.datasets || [];
    var values = [];
    datasets.forEach(function (dataset) {
      (dataset.data || []).forEach(function (raw) {
        var number = numericValue(raw);
        if (typeof number === "number") values.push(number);
      });
    });

    if (Array.isArray(data.labels)) {
      data.labels = data.labels.map(function (label) {
        if (typeof label !== "string") return label;
        var clean = label.replace(VARIATION, "").trim();
        return clean || label;
      });
    }

    var positive = values.length > 0 && values.every(function (n) { return n >= 0; });
    if (positive && !SKIP[config.type]) {
      var key = options.indexAxis === "y" ? "x" : "y";
      var scales = options.scales || (options.scales = {});
      var axis = scales[key] || (scales[key] = {});
      /* Só o começo negativo é defeito: um mínimo positivo (escala de datas) fica. */
      if (axis.min < 0 || axis.suggestedMin < 0) {
        delete axis.min;
        delete axis.suggestedMin;
        if (axis.ticks) delete axis.ticks.stepSize;
      }
      if (axis.min === undefined) axis.beginAtZero = true;
    }

    var plugins = options.plugins || (options.plugins = {});
    if (plugins.datalabels !== false) {
      var labels = plugins.datalabels || (plugins.datalabels = {});
      var original = labels.formatter;
      if (!original || !original.rainha) {
        var formatter = function (value, context) {
          var number = numericValue(value);
          return localize(original ? original(value, context) : number, number);
        };
        formatter.rainha = true;
        labels.formatter = formatter;
      }
    }
    return config;
  }

  var plugin = {
    id: "rainhaFormat",
    beforeInit: function (chart) {
      try {
        apply(chart.config);
      } catch (error) {
        console.warn("Formato do gráfico não aplicado", error);
      }
    },
  };

  function install(Chart) {
    if (!Chart || Chart.__rainhaFormat) return;
    Chart.__rainhaFormat = true;
    if (Chart.defaults) Chart.defaults.locale = LOCALE;
    Chart.register(plugin);
  }

  root.RainhaChartFormat = { apply: apply, install: install };
  install(root.Chart);
})(typeof window !== "undefined" ? window : globalThis);
