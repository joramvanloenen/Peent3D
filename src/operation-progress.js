// Display state is intentionally independent of worker messages and GPU polls.
// The compositor animates the activity stripe and a UI timer measures elapsed
// time even when a worker has not produced a progress event for many seconds.
export function createOperationProgress(root){
  const title=root.querySelector('[data-operation-title]');
  const detail=root.querySelector('[data-operation-detail]');
  const elapsed=root.querySelector('[data-operation-elapsed]');
  const bar=root.querySelector('[role=progressbar]');
  const fill=root.querySelector('[data-operation-fill]');
  let started=0,timer=null,lastFraction=0;
  function tick(){
    const seconds=Math.floor((performance.now()-started)/1000);
    elapsed.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  }
  function update(message,fraction){
    detail.textContent=message;
    // Stage counts are estimates of completed work, NOT estimates of time.
    // Unknown progress retains an indeterminate activity stripe.
    if(Number.isFinite(fraction)){
      lastFraction=Math.max(lastFraction,Math.min(1,Math.max(0,fraction)));
      fill.style.transform='scaleX('+lastFraction+')';
      bar.setAttribute('aria-valuenow',String(Math.round(lastFraction*100)));
      bar.setAttribute('aria-valuetext',message);
    }else{
      bar.removeAttribute('aria-valuenow');
      bar.setAttribute('aria-valuetext',message+' (working)');
    }
  }
  return {
    begin(name,message){
      clearInterval(timer);started=performance.now();lastFraction=0;
      title.textContent=name;root.hidden=false;
      fill.style.transform='scaleX(0)';
      update(message);tick();
      timer=setInterval(tick,250);
    },
    update,
    end(){
      clearInterval(timer);timer=null;root.hidden=true;
    }
  };
}
