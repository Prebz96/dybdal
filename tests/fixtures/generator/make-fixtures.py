import random, string, sys
random.seed(1)
CH = string.digits + string.ascii_letters + '_$'
def gid(): return ''.join(random.choice(CH) for _ in range(22))

class F:
    def __init__(s): s.lines=[]; s.n=0
    def add(s, txt):
        s.n += 1; s.lines.append(f"#{s.n}={txt};"); return s.n
    def out(s, schema, name, desc):
        return ("ISO-10303-21;\nHEADER;\n"
          f"FILE_DESCRIPTION(('ViewDefinition [CoordinationView]','{desc}'),'2;1');\n"
          f"FILE_NAME('{name}','2026-12-19T00:00:00',(''),(''),'','','');\n"
          f"FILE_SCHEMA(('{schema}'));\nENDSEC;\nDATA;\n" + "\n".join(s.lines) + "\nENDSEC;\nEND-ISO-10303-21;\n")

def num(x): 
    s = repr(float(x)); return s if 'e' not in s else f"{x:.6f}"

def base(f, prefix, ifc4):
    f.add("IFCSIUNIT(*,.LENGTHUNIT.,%s,.METRE.)" % (prefix))
    lu = f.n
    au = f.add("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)")
    ua = f.add(f"IFCUNITASSIGNMENT((#{lu},#{au}))")
    o = f.add("IFCCARTESIANPOINT((0.,0.,0.))")
    wcs = f.add(f"IFCAXIS2PLACEMENT3D(#{o},$,$)")
    ctx = f.add(f"IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#{wcs},$)")
    axc = f.add(f"IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Axis','Model',*,*,*,*,#{ctx},$,.GRAPH_VIEW.,$)")
    boc = f.add(f"IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,#{ctx},$,.MODEL_VIEW.,$)")
    proj = f.add(f"IFCPROJECT('{gid()}',$,'Testprosjekt',$,$,$,$,(#{ctx}),#{ua})")
    spl = f.add(f"IFCLOCALPLACEMENT($,#{wcs})")
    st = f.add(f"IFCBUILDINGSTOREY('{gid()}',$,'Plan 1',$,$,#{spl},$,$,.ELEMENT.,0.)")
    f.add(f"IFCRELAGGREGATES('{gid()}',$,$,$,#{proj},(#{st}))")
    zdir = f.add("IFCDIRECTION((0.,0.,1.))")
    return dict(axc=axc, boc=boc, spl=spl, st=st, zdir=zdir, wcs=wcs)

def wall(f, B, ifc4, name, origin, refdir, length, thick, height, center_y=0.0,
         profile='rect', isext=None, qto=None, layers=None, entity=None):
    ent = entity or ('IFCWALL' if ifc4 else 'IFCWALLSTANDARDCASE')
    lo = f.add(f"IFCCARTESIANPOINT(({num(origin[0])},{num(origin[1])},0.))")
    rd = f.add(f"IFCDIRECTION(({num(refdir[0])},{num(refdir[1])},0.))")
    ap = f.add(f"IFCAXIS2PLACEMENT3D(#{lo},#{B['zdir']},#{rd})")
    lp = f.add(f"IFCLOCALPLACEMENT(#{B['spl']},#{ap})")
    a0 = f.add("IFCCARTESIANPOINT((0.,0.))")
    a1 = f.add(f"IFCCARTESIANPOINT(({num(length)},0.))")
    pl = f.add(f"IFCPOLYLINE((#{a0},#{a1}))")
    axr = f.add(f"IFCSHAPEREPRESENTATION(#{B['axc']},'Axis','Curve2D',(#{pl}))")
    if profile == 'rect':
        pc = f.add(f"IFCCARTESIANPOINT(({num(length/2)},{num(center_y)}))")
        pp = f.add(f"IFCAXIS2PLACEMENT2D(#{pc},$)")
        prof = f.add(f"IFCRECTANGLEPROFILEDEF(.AREA.,$,#{pp},{num(length)},{num(thick)})")
    else:  # Archicad-stil: lukket polylinje
        y0, y1 = center_y - thick/2, center_y + thick/2
        ps = [f.add(f"IFCCARTESIANPOINT(({num(x)},{num(y)}))") for x,y in [(0,y0),(length,y0),(length,y1),(0,y1),(0,y0)]]
        poly = f.add("IFCPOLYLINE((" + ",".join(f"#{p}" for p in ps) + "))")
        prof = f.add(f"IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#{poly})")
    so = f.add(f"IFCEXTRUDEDAREASOLID(#{prof},#{B['wcs']},#{B['zdir']},{num(height)})")
    bor = f.add(f"IFCSHAPEREPRESENTATION(#{B['boc']},'Body','SweptSolid',(#{so}))")
    pds = f.add(f"IFCPRODUCTDEFINITIONSHAPE($,$,(#{axr},#{bor}))")
    if ifc4:
        w = f.add(f"{ent}('{gid()}',$,'{name}',$,$,#{lp},#{pds},$,.STANDARD.)")
    else:
        w = f.add(f"{ent}('{gid()}',$,'{name}',$,$,#{lp},#{pds},$)")
    if isext is not None:
        pv = f.add(f"IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.{'T' if isext else 'F'}.),$)")
        ps = f.add(f"IFCPROPERTYSET('{gid()}',$,'Pset_WallCommon',$,(#{pv}))")
        f.add(f"IFCRELDEFINESBYPROPERTIES('{gid()}',$,$,$,(#{w}),#{ps})")
    if qto:
        setname, vals = qto
        qs = []
        for k, val in vals.items():
            qs.append(f.add(f"IFCQUANTITYLENGTH('{k}',$,$,{num(val)}" + (",$)" if ifc4 else ")")))
        eq = f.add(f"IFCELEMENTQUANTITY('{gid()}',$,'{setname}',$,$,(" + ",".join(f"#{q}" for q in qs) + "))")
        f.add(f"IFCRELDEFINESBYPROPERTIES('{gid()}',$,$,$,(#{w}),#{eq})")
    if layers:
        lids = []
        for mname, t in layers:
            m = f.add(f"IFCMATERIAL('{mname}'" + (",$,$)" if ifc4 else ")"))
            lids.append(f.add(f"IFCMATERIALLAYER(#{m},{num(t)}" + (",$,$,$,$,$)" if ifc4 else ",$)")))
        ls = f.add("IFCMATERIALLAYERSET((" + ",".join(f"#{l}" for l in lids) + f"),'{name}'" + (",$)" if ifc4 else ")"))
        lu = f.add(f"IFCMATERIALLAYERSETUSAGE(#{ls},.AXIS2.,.POSITIVE.,{num(-sum(t for _,t in layers)/2)}" + (",$)" if ifc4 else ")"))
        f.add(f"IFCRELASSOCIATESMATERIAL('{gid()}',$,$,$,(#{w}),#{lu})")
    return w

def contain(f, B, ws):
    f.add(f"IFCRELCONTAINEDINSPATIALSTRUCTURE('{gid()}',$,$,$,(" + ",".join(f"#{w}" for w in ws) + f"),#{B['st']})")

# ---------- Revit-stil, cm, IFC4: hvert sjikt er egen vegg ----------
f = F(); B = base(f, '.CENTI.', True)
ws = []
Q = 'Qto_WallBaseQuantities'
# Bindingsverk 19,8 cm, akse i senter, y=0
ws.append(wall(f,B,True,'Basic Wall:Bindingsverk 48x198:1001',(0,0),(1,0),500,19.8,240,isext=True,
               qto=(Q,{'Length':500,'Height':240,'Width':19.8})))
# Kledning 2,3 cm: akse i samme punkt som stenderen, men kroppen forskjøvet ut (som Revits lokasjonslinje)
ws.append(wall(f,B,True,'Basic Wall:Utvendig kledning 23:1002',(0,0),(1,0),500,2.3,240,center_y=9.9+1.15,isext=True,
               qto=(Q,{'Length':500,'Height':240,'Width':2.3})))
# Gips 1,25 cm: egen plassering på innsiden
ws.append(wall(f,B,True,'Basic Wall:Gips 12,5:1003',(0,-(9.9+0.625)),(1,0),500,1.25,240,isext=False,
               qto=(Q,{'Length':500,'Height':240,'Width':1.25})))
# Parallell vegg 3 m unna: skal IKKE slås sammen
ws.append(wall(f,B,True,'Basic Wall:Innervegg 48x98:1004',(0,300),(1,0),400,12.3,240,isext=False,
               qto=(Q,{'Length':400,'Height':240,'Width':12.3})))
# Vinkelrett vegg som møter yttervegg: skal IKKE slås sammen
ws.append(wall(f,B,True,'Basic Wall:Innervegg 48x98:1005',(250,-11),(0,-1),300,12.3,240,isext=False,
               qto=(Q,{'Length':300,'Height':240,'Width':12.3})))
contain(f,B,ws)
open(sys.argv[1]+'/revit-sjikt-cm.ifc','w').write(f.out('IFC4','revit-sjikt-cm.ifc','Kunstig testfil laget for DYBDAL - Revit-stil, ikke en ekte eksport'))

# ---------- Archicad-stil, mm, IFC2x3: sammensatte vegger ----------
f = F(); B = base(f, '.MILLI.', False)
ws = []
ws.append(wall(f,B,False,'Yttervegg 250',(0,0),(1,0),4200,250,2500,profile='poly',isext=True,
               qto=('BaseQuantities',{'Length':4200,'Height':2500,'Width':250}),
               layers=[('Kledning 19x148',19),('Lekter 23x48',23),('Vindsperre',9),('Bindingsverk 48x198',198),('Dampsperre',1)]))
ws.append(wall(f,B,False,'Innervegg 123',(1500,-125),(0,-1),3000,123,2500,profile='poly',isext=False,
               layers=[('Gips 12,5',12.5),('Stendere 48x98',98),('Gips 12,5',12.5)]))
contain(f,B,ws)
open(sys.argv[1]+'/archicad-2x3-mm.ifc','w').write(f.out('IFC2X3','archicad-2x3-mm.ifc','Kunstig testfil laget for DYBDAL - Archicad-stil, ikke en ekte eksport'))
print('ok')
