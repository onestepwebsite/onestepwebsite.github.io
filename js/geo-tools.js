/* Great-circle distance & estimated flight time between two airports.
 * 暴露 window.GeoTools = { distance, flightTime, format }。
 */
(function () {
  'use strict';
  var R = 6371; // km

  function distance(lat1, lon1, lat2, lon2) {
    if ([lat1, lon1, lat2, lon2].some(function (v) { return v == null || isNaN(v); })) return null;
    var rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function flightTime(km) {
    if (km == null) return null;
    var cruise = 850; // km/h 典型窄体巡航
    var taxi = 40;    // 分钟地面滑行/起降
    return Math.round(km / cruise * 60 + taxi);
  }

  function format(km) {
    if (km == null) return '—';
    if (km < 1000) return Math.round(km) + ' km / ' + Math.round(km * 0.6214) + ' mi';
    return Math.round(km).toLocaleString() + ' km / ' + Math.round(km * 0.6214).toLocaleString() + ' mi';
  }
  function formatTime(min) {
    if (min == null) return '—';
    var h = Math.floor(min / 60), m = min % 60;
    return (h ? h + 'h ' : '') + (m ? m + 'm' : (h ? '' : '0m'));
  }

  window.GeoTools = { distance: distance, flightTime: flightTime, format: format, formatTime: formatTime };
})();
