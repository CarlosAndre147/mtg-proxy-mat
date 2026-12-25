async (page) => {
  const base=new URL(page.url()).origin,results=[];
  for(const width of [1440,390]){
    const context=await page.context().browser().newContext({viewport:{width,height:960}}),p=await context.newPage(),errors=[];
    p.on('pageerror',error=>errors.push(String(error)));
    try{
      await p.addInitScript(()=>localStorage.setItem('mtg-proxy-print-backs','1'));
      await p.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
      await p.goto(base);await p.evaluate(()=>SessionUI.ready);
      if(await p.locator('#print-backs').count()||!await p.locator('#print-dfc').isChecked())throw Error('Wrong initial face controls');
      await p.evaluate(()=>{
        setUiLang('pt',{persist:false});
        const face=color=>'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="63" height="88"><rect width="63" height="88" fill="'+color+'"/></svg>');
        const faces=[face('#cc8866'),face('#6688cc')];
        const printing={id:'synthetic-dfc',name:'DFC test',oracle_id:'synthetic-oracle',lang:'en',layout:'transform',type_line:'Creature',set:'tst',set_name:'Test set',collector_number:'1',released_at:'2020-01-01',frame:'2015',border_color:'black',finishes:['nonfoil'],image_status:'highres_scan',card_faces:faces.map((url,i)=>({name:'Face '+i,type_line:'Creature',image_uris:{large:url,normal:url}}))};
        const entry={name:'DFC test',qty:4,section:'mainboard',lang:'en',english:printing,prints:[printing],printIndex:0,faces,nativeFaces:true,status:'localized'};
        SessionUI.decks().push({id:'dfc-ui',title:'DFC test',selected:true,cards:[entry],printOptions:{lands:'all',tokens:false,sideboard:false,maybeboard:false}});
        SessionUI.switchDeck('dfc-ui');
      });
      const open=async()=>{if(await p.locator('#open-print-panel').isVisible())await p.locator('#open-print-panel').click();};
      await open();const control=p.locator('#print-dfc');await control.waitFor({state:'visible'});
      if(await control.evaluate(element=>!!element.closest('details')))throw Error('Face option is hidden in advanced settings');
      // Four cards of two faces take two A4 sheets, and one with the fronts only.
      const count=()=>p.locator('.paper-choice[data-paper="a4"] .paper-sheets').textContent();
      if(await count()!=='2 folhas')throw Error('Default sheet count mismatch');
      await control.uncheck();
      if(await count()!=='1 folha')throw Error('Unchecking did not update the sheets');
      if(await p.evaluate(()=>ProxyCore.printingSummary(SessionUI.decks(),SessionUI.options()).sheets)!==1)throw Error('Front-only sheet count mismatch');
      await p.evaluate(()=>SessionUI.flush());await p.reload();await p.evaluate(()=>SessionUI.ready);await open();
      if(await control.isChecked())throw Error('Explicit front-only preference was lost');
      await control.check();
      if(await count()!=='2 folhas')throw Error('Checking did not restore the sheets');
      const summary=await p.evaluate(()=>ProxyCore.printingSummary(SessionUI.decks(),SessionUI.options()));
      if(summary.sheets!==2||summary.counts.total!==4)throw Error('Pair layout or card-copy count changed');
      if(errors.length)throw Error(errors.join('\n'));
      results.push({width,defaultBoth:true,toggleUpdatesCounts:true,savedChoice:true,pairedSheets:2,copies:4,pageErrors:errors});
    }finally{await p.unrouteAll({behavior:'wait'});await context.close();}
  }
  return results;
}
