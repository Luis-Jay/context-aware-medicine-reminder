import React, { useEffect, useMemo, useRef } from "react";
import { StyleSheet, View, Text } from "react-native";
import { WebView } from "react-native-webview";
import { colors, fonts, radii, spacing } from "../theme";
import { Coordinate, HOME_RADIUS_METERS, haversineMeters } from "../services/home";

/**
 * Street map for Android without a Google Maps API key: MapLibre GL JS in a
 * WebView, drawing the free OpenFreeMap "liberty" style (OpenStreetMap data;
 * no key or sign-up, app use allowed). The home radius and the "you" dot are
 * drawn on top. Gestures are disabled, like the iOS map preview.
 *
 * If the tiles cannot load (offline), the distance label below still shows.
 */
const MAPLIBRE = "https://unpkg.com/maplibre-gl@4.7.1/dist";

function html(radius: number, primary: string, safe: string) {
  return `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="${MAPLIBRE}/maplibre-gl.css">
<script src="${MAPLIBRE}/maplibre-gl.js"></script>
<style>
html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#EEF4EC}
.you{width:16px;height:16px;border-radius:50%;background:${primary};border:3px solid #fff;box-shadow:0 0 0 7px rgba(36,88,166,.25)}
.home{width:28px;height:28px;border-radius:50%;background:${safe};border:3px solid #fff;display:flex;align-items:center;justify-content:center}
.home svg{width:16px;height:16px;fill:#fff}
.maplibregl-ctrl-attrib{font-size:9px}
</style></head><body><div id="map"></div><script>
var R=${radius}, map=null, you=null, home=null, pending=null, ready=false;
function circle(lon,lat){var pts=[],k=111320*Math.cos(lat*Math.PI/180);
  for(var i=0;i<=64;i++){var a=i/64*2*Math.PI;pts.push([lon+R*Math.cos(a)/k,lat+R*Math.sin(a)/111320]);}
  return {type:'Feature',geometry:{type:'Polygon',coordinates:[pts]}};}
function el(cls,inner){var d=document.createElement('div');d.className=cls;if(inner)d.innerHTML=inner;return d;}
function update(p){
  if(!map||!ready){pending=p;return;}
  var pts=[];
  if(p.home){pts.push([p.home.longitude,p.home.latitude]);
    map.getSource('ring').setData(circle(p.home.longitude,p.home.latitude));
    if(!home)home=new maplibregl.Marker({element:el('home','<svg viewBox="0 0 24 24"><path d="M12 3 2 12h3v8h5v-6h4v6h5v-8h3z"/></svg>')}).setLngLat(pts[0]).addTo(map);
    else home.setLngLat(pts[0]);}
  if(p.current){var c=[p.current.longitude,p.current.latitude];pts.push(c);
    if(!you)you=new maplibregl.Marker({element:el('you')}).setLngLat(c).addTo(map);else you.setLngLat(c);}
  if(pts.length===1)map.jumpTo({center:pts[0],zoom:16});
  else if(pts.length===2)map.fitBounds([[Math.min(pts[0][0],pts[1][0]),Math.min(pts[0][1],pts[1][1])],[Math.max(pts[0][0],pts[1][0]),Math.max(pts[0][1],pts[1][1])]],{padding:50,maxZoom:16,duration:0});
}
window.setPoints=function(p){update(p);};
try{
  map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/liberty',center:[121.0,14.6],zoom:15,interactive:false,attributionControl:{compact:true}});
  map.on('load',function(){
    map.addSource('ring',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
    map.addLayer({id:'ring-fill',type:'fill',source:'ring',paint:{'fill-color':'${safe}','fill-opacity':0.15}});
    map.addLayer({id:'ring-line',type:'line',source:'ring',paint:{'line-color':'${safe}','line-width':2}});
    ready=true;
    if(pending){var q=pending;pending=null;update(q);}
  });
}catch(e){}
</script></body></html>`;
}

export default function OpenFreeMap({ current, home }: { current: Coordinate | null; home: Coordinate | null }) {
  const ref = useRef<WebView>(null);
  const source = useMemo(() => ({ html: html(HOME_RADIUS_METERS, colors.primary, colors.safe), baseUrl: "https://tiles.openfreemap.org/" }), []);
  const payload = JSON.stringify({ current, home });

  useEffect(() => {
    ref.current?.injectJavaScript(`window.setPoints && window.setPoints(${payload}); true;`);
  }, [payload]);

  const meters = current && home ? haversineMeters(current, home) : null;
  const label = meters === null ? (current ? "Home not saved yet" : "") :
    meters < 1000 ? `${Math.round(meters)} m from home` : `${(meters / 1000).toFixed(1)} km from home`;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <WebView
        ref={ref}
        source={source}
        originWhitelist={["*"]}
        javaScriptEnabled
        scrollEnabled={false}
        style={styles.web}
        onLoadEnd={() => ref.current?.injectJavaScript(`window.setPoints && window.setPoints(${payload}); true;`)}
      />
      {!!label && <Text style={styles.label}>{label}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  web: { flex: 1, backgroundColor: "#EEF4EC" },
  label: {
    position: "absolute", right: spacing.sm, top: spacing.sm,
    fontSize: 14, fontFamily: fonts.medium, color: colors.textPrimary,
    backgroundColor: "rgba(255,255,255,0.92)", paddingHorizontal: spacing.sm, paddingVertical: 2,
    borderRadius: radii.pill, overflow: "hidden",
  },
});
